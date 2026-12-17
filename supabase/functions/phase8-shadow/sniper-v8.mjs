// Research strategy on closed UTC bars. All gates preserve the parent clock.
import {aggregate,scan,replay} from './sniper.mjs';
import {scanV2,newsOK} from './sniper-v2.mjs';
import {regime,route} from './sniper-v4.mjs';
import {macroAt,macroPass,scanV7} from './sniper-v7.mjs';

const H4=14400;
const averageClose8=xs=>xs.reduce((s,x)=>s+x.c,0)/xs.length;
export function direction8(h4,at){
  // At an exact boundary the candle just finished is eligible.
  let l=0,r=h4.length;
  while(l<r){
    const mid=(l+r)>>1;
    if(h4[mid].t+H4<=at) l=mid+1; else r=mid;
  }
  if(l<12) return 0;
  const bars=h4.slice(l-12,l),last=bars[11];
  if(at-last.t>=2*H4||at-bars[0].t>12*H4+72*3600) return 0;
  const fast=averageClose8(bars.slice(-4)),slow=averageClose8(bars);
  return last.c>fast&&fast>slow?1:last.c<fast&&fast<slow?-1:0;
}
export function accepts8(s){
  return s.h4===(s.side==='BUY'?1:-1)&&macroPass(s,'yield');
}

export function scanV8(bars,name,cost,obs=[],{events=[],lagDays=2}={}){
  if(!['intraday','swing'].includes(name)) throw Error('Unknown mode');
  if(!Number.isInteger(lagDays)||lagDays<2) throw Error('Use a lag of at least two dates');
  if(events.some((t,i)=>!Number.isFinite(t)||(i&&t<events[i-1]))) throw Error('Calendar order');
  if(obs.some((x,i)=>!Number.isFinite(x.t)||!Number.isFinite(x.rate)||!Number.isFinite(x.dxy)||(i&&x.t<=obs[i-1].t))) throw Error('Invalid macro history');
  const intra=name==='intraday';
  const parent=intra?scanV2(bars,name,cost):scanV7(bars,name,cost,obs,{lagDays});
  const h4=intra?aggregate(bars,900,H4):[];
  const candidates=intra?parent.signals.map(s=>({...s,h4:direction8(h4,s.at),
    setup:s.zone,macro:macroAt(obs,s.at,lagDays)})):parent.signals;
  const signals=candidates.filter(s=>(intra?accepts8(s):s.side==='BUY')&&newsOK(s.at,events));
  const state=parent.state==='CANDIDATE'&&signals.at(-1)?.at!==parent.asOf?'WAIT':parent.state;
  return {signals,candidates,state,asOf:parent.asOf,width:parent.width,feedAt:parent.feedAt};
}

// Diagnostic only. Ignore sells BEFORE reserving their windows, while
// retaining V4 range reservations exactly as the parent would for each scan.
export function rescanSwing8(bars,cost){
  const raw=scan(bars,'swing',cost,(a,h)=>{
    const p=route(a,regime(h));
    return p&&p.dir<0&&p.details.regime!=='RANGE'?null:p;
  });
  return raw.signals.filter(s=>s.regime!=='RANGE'&&s.side==='BUY');
}

// Stress test: join at minute 5 with the original levels, time limit and gap
// rule. Cancel if either level already traded. Replay only the remaining 10
// minutes of the first bar. Keep the simulator's stop-first convention.
export function delayedEntry8(s,byTime,five,cost){
  const [first,next,last]=[0,300,600].map(dt=>five.get(s.at+dt));
  if(!first||!next||!last||!byTime.get(s.at)) return {status:'missing'};
  if(first.l<=Math.min(s.stop,s.target)||first.h>=Math.max(s.stop,s.target)) return {status:'preHit'};
  const tail={t:s.at,o:next.o,h:Math.max(next.h,last.h),l:Math.min(next.l,last.l),c:last.c};
  return replay(s,{get:t=>t===s.at?tail:byTime.get(t)},cost);
}

