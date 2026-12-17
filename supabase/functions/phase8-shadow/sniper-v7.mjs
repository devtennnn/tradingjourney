// V7 research, closed UTC candles only. A rejected candidate keeps its time slot.
import {scan} from './sniper.mjs';
import {sessionOK,newsOK} from './sniper-v2.mjs';
import {scanV4} from './sniper-v4.mjs';

const daySeconds=86400;

export function macroCalendar(dxyCsv,yieldCsv){
  const parse=(text,column)=>{
    const [header,...rows]=text.trim().split(/\r?\n/);
    const keys=header.split(','),idx=keys.indexOf(column);
    if(keys[0]!=='date'||idx<0) throw Error('Expected date and '+column);
    const data=new Map();
    for(const row of rows){
      const values=row.split(','),day=values[0];
      if(!values[idx]) continue;
      if(!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||
         !Number.isFinite(+values[idx])||data.has(day)) throw Error('Invalid observation '+day);
      data.set(day,+values[idx]);
    }
    return data;
  };
  const dollars=parse(dxyCsv,'dxy_value'),rates=parse(yieldCsv,'us10y');
  const observations=[...rates.keys()].filter(k=>dollars.has(k)).sort().map(k=>({
    t:Date.parse(k)/1000,dxy:dollars.get(k),rate:rates.get(k)
  }));
  if(observations.length<6) throw Error('Need 6 common dates');
  return observations;
}

export function macroAt(obs,at,lagDays=2){
  if(!Number.isInteger(lagDays)||lagDays<2) throw Error('Minimum lag two UTC dates');
  const cutoff=(Math.floor(at/daySeconds)-lagDays)*daySeconds;
  let l=0,r=obs.length;
  while(l<r){
    const m=(l+r)>>1;
    if(obs[m].t<=cutoff) l=m+1; else r=m;
  }
  if(l<6||cutoff-obs[l-1].t>5*daySeconds||obs[l-1].t-obs[l-6].t>14*daySeconds) return null;
  const last=obs[l-1],prior=obs[l-6];
  return {observation:last.t,dollar:last.dxy-prior.dxy,yieldChange:last.rate-prior.rate};
}

export function macroPass(s,mode='both'){
  if(mode==='off') return true;
  if(!s.macro) return false;
  const d=s.side==='BUY'?1:-1;
  const dollar=d*s.macro.dollar<0,rate=d*s.macro.yieldChange<0;
  if(mode==='dollar') return dollar;
  if(mode==='yield') return rate;
  if(mode!=='both') throw Error('Unknown macro mode');
  return dollar&&rate;
}

// London / NY morning. Closed H1 trend, directional close through the prior
// two-hour range, limited extension. Never use the breakout bar in ATR.
export function breakout7(a,h){
  const x=a.at(-1),dir=Math.sign(x.c-x.o),width=x.h-x.l;
  const avg=xs=>xs.reduce((s,b)=>s+b.c,0)/xs.length;
  const fast=avg(h.slice(-4));
  if(!dir||!width||dir*(fast-avg(h))<=0||dir*(h.at(-1).c-fast)<=0) return null;
  const atr=a.slice(1,-1).reduce((s,b,i)=>s+Math.max(b.h,a[i].c)-Math.min(b.l,a[i].c),0)/14;
  if(!(atr>0)||width>2*atr||Math.abs(x.c-x.o)<0.5*width) return null;
  const prior=a.slice(-9,-1);
  const level=dir>0?Math.max(...prior.map(b=>b.h)):Math.min(...prior.map(b=>b.l));
  const distance=dir*(x.c-level);
  if(distance<0.1*atr||distance>atr) return null;
  const tip=dir>0?x.l:x.h;
  const risk=Math.max(1.25*atr,dir*(x.c-tip)+0.2*atr);
  return {dir,level,risk,details:{atr,setup:'h1-m15-break'}};
}

export function scanV7(bars,name,cost,obs,{events=[],lagDays=2}={}){
  if(!['intraday','swing'].includes(name)) throw Error('Unknown mode');
  if(events.some((x,i)=>!Number.isFinite(x)||(i&&x<events[i-1]))) throw Error('Calendar order');
  if(obs.some((x,i)=>!Number.isFinite(x.t)||!Number.isFinite(x.dxy)||!Number.isFinite(x.rate)||(i&&x.t<=obs[i-1].t))) throw Error('Invalid macro sequence');
  const intra=name==='intraday';
  const raw=intra?scan(bars,name,cost,(a,h,at)=>{
    const hour=new Date(at*1000).getUTCHours();
    if(hour<7||hour>=17||!sessionOK(at,name)) return null;
    return breakout7(a,h);
  }):scanV4(bars,name,cost);
  // First reserve all V4 windows. Only then drop range positions.
  const candidates=raw.signals.filter(s=>s.regime!=='RANGE').map(s=>({...s,macro:macroAt(obs,s.at,lagDays)}));
  const signals=candidates.filter(s=>(!intra||macroPass(s))&&newsOK(s.at,events));
  const state=raw.state==='CANDIDATE'&&signals.at(-1)?.at!==raw.asOf?'WAIT':raw.state;
  return {signals,candidates,state,asOf:raw.asOf,width:raw.width,feedAt:raw.feedAt};
}

