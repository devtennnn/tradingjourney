import {aggregate} from './sniper.mjs';
import {retest} from './sniper-v2.mjs';
import {macroAt,macroPass} from './sniper-v7.mjs';
import {direction8} from './sniper-v8.mjs';

export const models=['X','Z','AA','T'];
export const source='Binance · XAUT/USDT shifted to spot';
const hour=zone=>{
  const fmt=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',hourCycle:'h23',timeZone:zone});
  return t=>Number(fmt.format(t*1000));
};
const london=hour('Europe/London'),ny=hour('America/New_York');
const between=(h,a,b)=>h>=a&&h<b;
const active=r=>['pending','open','partial'].includes(r.status);
export function settle(original,book,through){
  const s={...original},d=s.side==='BUY'?1:-1;
  const finish=(status,px,t)=>{
    const value=d*(px-s.entry);
    const gross=s.partial?(.5*d*(s.tp1-s.entry)+.5*value):value;
    return {...s,status,exit:px,closed:t,net:(gross-.60)/Math.abs(s.entry-s.stop)};
  };
  for(let t=s.next;t+300<=through&&t<s.expires;t+=300){
    const b=book.get(t);
    if(!b){
      if(through-t>=1200)return {...s,status:'missing',closed:through};
      break;
    }
    if(s.entry==null){
      if(Math.abs(b.o-s.reference)>.15*Math.abs(s.reference-s.stop))
        return {...s,status:'gap',closed:t,entry:b.o};
      s.entry=b.o; s.status='open';
    }
    s.next=t+300;
    if(d===1?b.l<=s.stop:b.h>=s.stop)
      return finish('stop',d===1?Math.min(b.o,s.stop):Math.max(b.o,s.stop),t+300);
    const reaches=px=>d===1?b.h>=px:b.l<=px;
    if(s.tp1!=null&&!s.partial&&reaches(s.tp1)){
      s.partial=t+300;s.status='partial';
    }
    if(reaches(s.target))return finish('target',s.target,t+300);
    if(s.next===s.expires)return finish('time',b.c,s.next);
  }
  return s;
}
export function decide({at,m5,m15,macro}){
  const a=m5.slice(-16),h=m15.slice(-12);
  const utcDay=new Date(at*1000).getUTCDay(),n=ny(at),l=london(at);
  const localDay=new Date((at-5*3600)*1000).getUTCDay();
  const market=localDay!==6&&!(localDay===0&&n<18)&&!(localDay===5&&n>=17)&&n!==17;
  const wide=between(n,7,16)||between(l,7,16);
  const regular=between(n,8,12)||between(l,8,12);
  let expires=at+14400;
  for(let t=at;t<expires;t+=300)if(ny(t)>=(utcDay===5?16:17)){expires=t;break}
  const h4=direction8(aggregate(m15,900,14400),at);
  const obs=macroAt(macro.map(([date,dollar,rate])=>({t:Date.parse(date)/1000,dxy:dollar,rate})),at,2);
  const diag={market,wide,regular,expires,nyMorning:between(n,8,12),h4,macroDate:obs?.observation??null};
  if(!market||!wide)return {...diag,reason:'session'};
  if(a.length<16||a[15].t+300!==at||at-a[9].t!==2100||h.length<12||
      at-h[11].t>=1800||at-h[0].t>12*900+72*3600)return {...diag,reason:'candles'};
  const p=retest(a,h);
  if(!p)return {...diag,reason:'retest'};
  if(.6>.12*p.risk)return {...diag,reason:'risk'};
  const side=p.dir===1?'BUY':'SELL';
  const reason=!obs?'macro':h4!==p.dir?'h4':!macroPass({side,macro:obs},'yield')?'yield':'ready';
  return {...diag,reason,parent:true,reference:a[15].c,side,dir:p.dir,risk:p.risk};
}
export function schedule(at,diag,info,occupied){
  const changes=[],why={};
  let until=info.tUntil||0;
  const reserved=at<until;
  if(diag.regular&&!reserved&&diag.parent)until=at+14400;
  for(const model of models){
    const t=model==='T';
    let reason=diag.reason;
    if(occupied.has(model))reason='occupied';
    else if(t&&!diag.nyMorning)reason='ny';
    else if(t&&reserved)reason='reserved';
    else if(!t&&diag.expires-at<3600)reason='session';
    why[model]=reason;
    if(reason!=='ready')continue;
    const {reference,dir,risk,side}=diag;
    const rr=model==='Z'?3:2;
    changes.push({model,at,side,reference,stop:reference-dir*risk,target:reference+dir*rr*risk,
      rr,tp1:model==='AA'?reference+dir*risk:null,expires:t?at+14400:diag.expires,
      status:'pending',next:at,entry:null,net:null});
  }
  return {changes,why,tUntil:until};
}
export function step({now,started,previous,orders,raw5,raw15,macro}){
  const at=Math.floor(now/300)*300;
  const m5=aggregate(raw5,300,300,at),m15=aggregate(raw15,900,900,at);
  const book=new Map(m5.map(b=>[b.t,b]));
  const last=m5.length?m5.at(-1).t+300:0;
  const changes=[],occupied=new Set();
  for(const s of orders){
    const next=active(s)?settle(s,book,Math.min(at,last)):s;
    if(JSON.stringify(next)!==JSON.stringify(s))changes.push(next);
    if(active(next)||(['gap','missing'].includes(next.status)&&next.expires>at))occupied.add(s.model);
  }
  const diag=decide({at,m5,m15,macro});
  let info={...previous,source,last,macroDate:diag.macroDate,h4:diag.h4};
  if(at<=started||at<=Number(previous.bar||0))return {info,changes};
  if(last!==at&&diag.market&&diag.wide){
    return {info:{...info,health:'stale'},changes};
  }
  if(now-at>240)return {info:{...info,health:'late'},changes};
  const run=schedule(at,diag,info,occupied);
  info={...info,health:diag.market&&diag.wide&&!diag.macroDate?'macro':'ok',
        bar:at,why:run.why,tUntil:run.tUntil,
        missed:(previous.missed||0)+(previous.bar?Math.max(0,(at-previous.bar)/300-1):0)};
  return {info,changes:[...changes,...run.changes]};
}
