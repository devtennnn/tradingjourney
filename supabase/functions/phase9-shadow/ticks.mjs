import {decide,schedule} from '../phase8-shadow/engine.mjs';
import {aggregate} from '../phase8-shadow/sniper.mjs';

const live=s=>['open','partial'].includes(s.status);
const dir=s=>s.side==='BUY'?1:-1;
const quote=([ms,bid,ask])=>({ms,bid,ask});

export function validate(data,now){
  const {server,symbol,demo,ticks}=data;
  if(server!=='Exness-MT5Trial17'||demo!==true||symbol!=='XAUUSDm')throw Error('source');
  if(!Array.isArray(ticks)||!ticks.length||ticks.length>12000)throw Error('ticks');
  let prev=now-100000;
  for(const q of ticks){
    if(!Array.isArray(q)||q.length!==3)throw Error('tick');
    const [ms,bid,ask]=q;
    if(!Number.isSafeInteger(ms)||ms<prev||ms>now+2000||!Number.isFinite(bid)||
       !Number.isFinite(ask)||bid<=0||ask<bid)throw Error('invalid quote');
    prev=ms;
  }
  if(now-prev>15000)throw Error('stale');
  return quote(ticks.at(-1));
}

export function enter(s,q){
  const d=dir(s),entry=d>0?q.ask:q.bid;
  const risk=Math.abs(s.reference-s.stop);
  if(Math.abs(entry-s.reference)>.15*risk||q.ask-q.bid>.12*risk)
    return {...s,status:'gap',rejected:q,closed:q.ms/1000};
  return {...s,status:'open',entry,entryQuote:q};
}

export function settle(s,ticks){
  const d=dir(s);
  for(const row of ticks){
    const q=quote(row),px=d>0?q.bid:q.ask;
    const timed=q.ms>=s.expires*1000;
    const stop=d*(px-s.stop)<=0;
    if(!timed&&!stop&&s.tp1!=null&&!s.partial&&d*(px-s.tp1)>=0)
      s={...s,partial:q.ms/1000,partialQuote:q,status:'partial'};
    const target=d*(px-s.target)>=0;
    if(timed||stop||target){
      // Stop gaps and time exits execute on the observed side. Limit fills capped at TP.
      const exit=timed||stop?px:s.target;
      const weighted=s.partial?(exit+s.tp1)/2:exit;
      return {...s,status:timed?'time':stop?'stop':'target',exit,exitQuote:q,
        closed:q.ms/1000,net:d*(weighted-s.entry)/Math.abs(s.entry-s.stop)};
    }
  }
  return s;
}

function closed(rows,step,at){
  if(!Array.isArray(rows)||rows.length>600)return [];
  try{return aggregate(rows.map(([t,o,h,l,c])=>({t,o,h,l,c})),step,step,at)}
  catch{return []}
}

export function processBatch({data,now,previous,orders,macro,started}){
  const q=validate(data,now),prev=previous.quote;
  if(prev&&q.ms<=prev.ms)throw Error('replay');
  const at=Math.floor(q.ms/300000)*300;
  const info={...previous,quote:q,server:data.server,symbol:data.symbol};
  const changes=[],occupied=new Set();
  // Require the previous watermark in the overlapping tick stream for open positions.
  const from=prev?data.ticks.findLastIndex(([ms,b,a])=>ms===prev.ms&&b===prev.bid&&a===prev.ask):-1;
  const fresh=from<0?[]:data.ticks.slice(from+1);
  if(prev&&from<0)info.breaks=(info.breaks||0)+1;
  for(const s of orders){
    const next=live(s)?(from<0?{...s,status:'missing',closed:q.ms/1000,net:null}:settle(s,fresh)):s;
    if(next!==s)changes.push(next);
    if(live(next)||next.closed>at||(['gap','missing'].includes(next.status)&&next.expires>at))
      occupied.add(s.model);
  }
  if(at<=started||at<=(info.bar||0))return {info,changes};
  const m5=closed(data.m5,300,at),m15=closed(data.m15,900,at);
  const diag=decide({at,m5,m15,macro});
  const incomplete=m5.at(-1)?.t!==at-300||m15.at(-1)?.t!==Math.floor(at/900)*900-900;
  if(incomplete||now/1000-at>60){
    info.health=incomplete?'candles':'late';
    return {info,changes};
  }
  const run=schedule(at,diag,info,occupied);
  for(const s of run.changes){
    const fill=enter(s,q);
    if(fill.status==='gap')run.why[s.model]='gap';
    changes.push(fill);
  }
  Object.assign(info,{health:diag.market&&diag.wide&&!diag.macroDate?'macro':'ok',
    bar:at,h4:diag.h4,macroDate:diag.macroDate,why:run.why,tUntil:run.tUntil,
    missed:(info.missed||0)+Math.max(0,Math.floor((at-(info.bar||Math.floor(started/300)*300))/300)-1)});
  return {info,changes};
}
