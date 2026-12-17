// @ts-nocheck
import {step,source} from './engine.mjs';
const base=Deno.env.get('SUPABASE_URL')+'/rest/v1/';
const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
async function db(path,body){
  const r=await fetch(base+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
    signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('db '+path.split('?')[0]+' '+r.status);
  return r.json();
}
async function candles(tf,limit){
  const rows=await db('market_candles?select=t,o,h,l,c&symbol=eq.XAUUSD&source=eq.'+encodeURIComponent(source)+
    '&tf=eq.'+tf+'&order=t.desc&limit='+limit);
  return rows.reverse().map(b=>({t:Date.parse(b.t)/1000,o:+b.o,h:+b.h,l:+b.l,c:+b.c}));
}
async function csv(url){
  const r=await fetch(url,{signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error('feed');
  return (await r.text()).trim().split(/\r?\n/).map(s=>s.replaceAll('"','').split(','));
}
async function refresh(previous,now){
  const year=new Date(now*1000).getUTCFullYear();
  const years=new Date(now*1000).getUTCMonth()===0?[year-1,year]:[year];
  const [d,...tables]=await Promise.all([csv('https://www.thetrading.tools/data/indicators/dxy.csv'),
    ...years.map(y=>csv('https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/'+y+'/all?type=daily_treasury_yield_curve&field_tdr_date_value='+y+'&page&_format=csv'))]);
  const dollars=new Map(d.slice(1).map(r=>[r[0],+r[1]]));
  const map=new Map(previous.map(r=>[r[0],r]));
  for(const [cols,...rows] of tables){
    const i=cols.indexOf('10 Yr');
    for(const row of rows){
      const [m,day,y]=row[0].split('/');
      if(!y)continue;
      const date=[y,m.padStart(2,'0'),day.padStart(2,'0')].join('-');
      const usd=dollars.get(date),rate=+row[i];
      if(usd>0&&rate>0&&Date.parse(date)<=now*1000)map.set(date,[date,usd,rate]);
    }
  }
  return [...map.values()].sort((a,b)=>a[0].localeCompare(b[0])).slice(-40);
}
Deno.serve(async req=>{
  const supplied=req.headers.get('x-cron-key');
  const reject=()=>new Response('Forbidden',{status:403});
  if(req.method!=='POST'||!supplied)return reject();
  try{
    const [cfg]=await db('ai_bot_config?select=value&key=eq.cron_secret');
    if(!cfg?.value||cfg.value!==supplied)return reject();
    const [state]=await db('phase8_monitor?id=eq.1');
    let macro=state.macro,info={...state.info};
    const now=Math.floor(Date.now()/1000);
    if(now-(info.refresh||0)>=21600){
      info.refresh=now;
      try{macro=await refresh(macro,now);info.refreshOK=true}catch{info.refreshOK=false}
    }
    const [raw5,raw15,existing]=await Promise.all([candles(300,180),candles(900,560),
      db('phase8_paper?select=trade&or=(at.gte.'+(now-18000)+',trade->>status.in.(pending,open,partial))&order=at.desc')]);
    const output=step({now:Math.floor(Date.now()/1000),started:Date.parse(state.started_at)/1000,
      previous:info,orders:existing.map(r=>r.trade),raw5,raw15,macro});
    const ok=await db('rpc/phase8_save',{ver:state.version,snapshot:output.info,observations:macro,changes:output.changes});
    return Response.json({ok,health:output.info.health,count:output.changes.length});
  }catch(e){console.error(String(e.message).slice(0,90));return Response.json({ok:false},{status:500})}
});
