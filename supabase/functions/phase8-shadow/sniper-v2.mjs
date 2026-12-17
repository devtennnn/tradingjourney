import {scan} from './sniper.mjs';

const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const hi=a=>Math.max(...a.map(x=>x.h));
const lo=a=>Math.min(...a.map(x=>x.l));
const localHour=zone=>{
  const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',hourCycle:'h23'});
  return t=>Number(fmt.format(t*1000));
};
const london=localHour('Europe/London'),newYork=localHour('America/New_York');
export function sessionOK(t,name){
  const a=london(t),b=newYork(t);
  return (a>=8 && a<12)||(b>=8 && b<(name==='intraday'?12:16));
}
export function newsOK(t,events){
  let l=0,r=events.length;
  while(l<r){
    const mid=(l+r)>>1;
    if(events[mid]<t-1800) l=mid+1; else r=mid;
  }
  return l===events.length || events[l]>t+1800;
}

// Last 16 closed entry bars, last 12 completed higher-timeframe bars.
// First find a directional close through a six-bar extreme. Then require
// a pullback into an unbroken displacement zone and a close out of it.
export function retest(a,h){
  const close=h.map(x=>x.c),slow=avg(close),fast=avg(close.slice(-4));
  const d=fast>slow&&close.at(-1)>fast?1:fast<slow&&close.at(-1)<fast?-1:0;
  if(!d) return null;
  const x=a[15],range=x.h-x.l;
  const atr=avg(a.slice(1,15).map((v,i)=>Math.max(v.h-v.l,Math.abs(v.h-a[i].c),Math.abs(v.l-a[i].c))));
  if(!atr||!range||range>2*atr||d*(x.c-x.o)<=0) return null;
  const tip=d>0?x.l:x.h;
  if(d*(x.c-tip)<0.65*range) return null;
  for(let i=14;i>=9;i--){
    const impulse=a[i],prior=a.slice(i-6,i),level=d>0?hi(prior):lo(prior);
    if(d*(impulse.c-level)<=0.05*atr || d*(impulse.c-impulse.o)<0.6*atr) continue;
    const midpoint=(hi(a.slice(i-6,15))+lo(a.slice(i-6,15)))/2;
    const sweep=d>0?tip<lo(a.slice(12,15)):tip>hi(a.slice(12,15));
    const value=d*(tip-midpoint)<=0;
    const zones=[];
    if(i<14){
      const left=a[i-1],right=a[i+1];
      if(d>0 && right.l>left.h) zones.push(['FVG',left.h,right.l,i+2]);
      if(d<0 && right.h<left.l) zones.push(['FVG',right.h,left.l,i+2]);
    }
    const ob=prior.slice(-3).reverse().find(b=>d*(b.c-b.o)<0);
    if(ob) zones.push(['OB',ob.l,ob.h,i+1]);
    for(const [zone,low,high,start] of zones){
      const edge=d>0?high:low,far=d>0?low:high;
      if(d*(tip-edge)>0 || d*(tip-far)<-0.25*atr || d*(x.c-edge)<=0) continue;
      if(a.slice(start,15).some(b=>d*(b.c-far)<0)) continue;
      if(!value&&!sweep) continue;
      const stop=d>0?Math.min(tip,low):Math.max(tip,high);
      const risk=Math.max(atr,d*(x.c-stop)+0.2*atr);
      if(risk>2.5*atr) continue;
      const before=a[i-1].c-a[i-6].c;
      return {dir:d,level,risk,details:{structure:d*before<0?'CHoCH':'BOS',zone,value,sweep,
        displacement:d*(impulse.c-impulse.o)/atr,body:d*(x.c-x.o)/range}};
    }
  }
  return null;
}

export function scanV2(bars,name,cost,events=[]){
  if(events.some((x,i)=>!Number.isFinite(x)||(i&&x<events[i-1]))) throw Error('Unsorted calendar');
  return scan(bars,name,cost,(a,h,at)=>{
    if(!sessionOK(at,name)||!newsOK(at,events)) return null;
    return retest(a,h);
  });
}

