// @ts-nocheck
import {processBatch} from './ticks.mjs';
const base=Deno.env.get('SUPABASE_URL')+'/rest/v1/';
const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
async function db(path,body){
  const r=await fetch(base+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
    signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('db '+path.split('?')[0]+' '+r.status);
  return r.json();
}

Deno.serve(async req=>{
  const reject=(status)=>new Response(null,{status});
  const supplied=req.headers.get('x-feed-key')||'';
  if(req.method!=='POST'||!/^[0-9a-f]{64}$/.test(supplied))return reject(403);
  if(!(Number(req.headers.get('content-length'))>0&&Number(req.headers.get('content-length'))<=600000))
    return reject(413);
  try{
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(supplied))))
      .map(x=>x.toString(16).padStart(2,'0')).join('');
    const [state]=await db('phase9_monitor?id=eq.1');
    if(!state?.key_hash||state.key_hash!==hash)return reject(403);
    const data=await req.json();
    const [rows,[shared]]=await Promise.all([
      db('phase9_paper?select=trade&or=(trade->>status.in.(open,partial),at.gte.'+(Math.floor(Date.now()/1000)-15000)+')'),
      db('phase8_monitor?select=macro&id=eq.1')
    ]);
    let result;
    try{
      result=processBatch({data,now:Date.now(),previous:state.info,started:Date.parse(state.started_at)/1000,
        orders:rows.map(r=>r.trade),macro:shared.macro});
    }catch{return reject(422)}
    const saved=await db('rpc/phase9_save',{ver:state.version,snapshot:result.info,changes:result.changes});
    if(!saved)return reject(409);
    return Response.json({accepted:result.info.quote.ms,bar:result.info.bar||0});
  }catch{return reject(503)}
});
