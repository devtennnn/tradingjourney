// Regime router for closed candles. UTC timestamps in seconds.
import {scan,modes} from './sniper.mjs';
import {newsOK} from './sniper-v2.mjs';
const average=a=>a.reduce((s,x)=>s+x,0)/a.length;
const ranges=a=>a.slice(1).map((x,i)=>Math.max(x.h,a[i].c)-Math.min(x.l,a[i].c));
const upper=a=>Math.max(...a.map(x=>x.h));
const lower=a=>Math.min(...a.map(x=>x.l));

export function regime(h){
  if(h.length!==12) return 'UNCLEAR';
  const r=ranges(h),normal=average(r.slice(0,8)),recent=average(r.slice(8));
  if(!normal||recent<0.65*normal) return 'QUIET';
  if(recent>1.6*normal) return 'VOLATILE';
  const path=h.slice(1).reduce((s,x,i)=>s+Math.abs(x.c-h[i].c),0);
  if(!path) return 'UNCLEAR';
  const efficiency=(h.at(-1).c-h[0].c)/path;
  const fast=average(h.slice(-4).map(x=>x.c));
  if(efficiency>=0.35&&h.at(-1).c>fast) return 'UP';
  if(efficiency<=-0.35&&h.at(-1).c<fast) return 'DOWN';
  return Math.abs(efficiency)<=0.20?'RANGE':'UNCLEAR';
}

// Use the completed higher timeframe for routing. Exclude the trigger bar from ATR.
export function route(a,state){
  if(a.length!==16) return null;
  const x=a.at(-1),prior=a.slice(0,-1),v=average(ranges(prior));
  const width=x.h-x.l;
  if(!v||!width||width>2.5*v||x.c===x.o) return null;
  const dir=Math.sign(x.c-x.o),tip=dir>0?x.l:x.h;
  if(dir*(x.c-tip)<0.65*width) return null;
  let level,setup;
  if(state==='UP'||state==='DOWN'){
    if(dir!==(state==='UP'?1:-1)) return null;
    level=average(prior.slice(-8).map(y=>y.c));
    const edge=dir>0?prior.at(-1).h:prior.at(-1).l;
    if(dir*(tip-level)>0.15*v||dir*(tip-level)<-v||dir*(x.c-level)<=0||dir*(x.c-edge)<=0) return null;
    setup='pullback';
  }else if(state==='RANGE'){
    const box=prior.slice(-12),top=upper(box),bottom=lower(box);
    level=dir>0?bottom:top;
    if(dir*(tip-level)>0.1*v||dir*(x.c-level)<=0||dir*((top+bottom)/2-x.c)<v) return null;
    setup='reversion';
  }else if(state==='VOLATILE'){
    const box=prior.slice(-11,-1),impulse=prior.at(-1);
    level=dir>0?upper(box):lower(box);
    if(dir*(impulse.c-level)<0.1*v||dir*(x.c-impulse.c)<=0||dir*(tip-level)<-0.3*v) return null;
    setup='continuation';
  }else return null;
  const risk=Math.max(v,dir*(x.c-tip)+0.25*v);
  if(risk>2*v) return null;
  return {dir,level,risk,details:{regime:state,setup,atr:v}};
}

export function scanV4(bars,name,cost,events=[]){
  if(!Object.hasOwn(modes,name)) throw Error('Unknown mode');
  if(events.some((x,i)=>!Number.isFinite(x)||(i&&x<events[i-1]))) throw Error('Unsorted events');
  return scan(bars,name,cost,(a,h,at)=>{
    const hour=new Date(at*1000).getUTCHours();
    if(name==='intraday'&&(hour<7||hour>=17)) return null;
    if(!newsOK(at,events)) return null;
    return route(a,regime(h));
  });
}

// Expanding-window diagnostic, not the baseline. Keep the original reservation
// schedule. Each year's gates use only prior years' expired paper positions.
export function walkForward(rows,years){
  const kept=[],gates={};
  for(const y of years){
    const start=Date.UTC(y,0,1)/1000,end=Date.UTC(y+1,0,1)/1000;
    const allowed=['UP','DOWN','RANGE','VOLATILE'].filter(k=>{
      const train=rows.filter(x=>x.regime===k&&x.expires<start&&Number.isFinite(x.r));
      return train.length>=12&&average(train.map(x=>x.r))>0;
    });
    gates[y]=allowed;
    kept.push(...rows.filter(x=>x.at>=start&&x.at<end&&allowed.includes(x.regime)));
  }
  return {kept,gates};
}

