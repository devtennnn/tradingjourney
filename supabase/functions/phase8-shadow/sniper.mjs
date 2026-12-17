// Independent paper scanners. Input is UTC M15 OHLC with candle-open timestamps.
export const modes = {
  intraday: {base:900, trend:3600, hold:4*3600, rr:2},
  swing: {base:3600, trend:14400, hold:48*3600, rr:3}
};
const ny = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'numeric',hourCycle:'h23'});
const hours = new Map();
function session(t){
  const h=Math.floor(t/3600);
  if(!hours.has(h)){
    const parts=ny.formatToParts(h*3600000);
    const day=parts.find(p=>p.type==='weekday').value;
    const hour=Number(parts.find(p=>p.type==='hour').value);
    hours.set(h,{day,hour,open:day!=='Sat' && hour!==17 && !(day==='Fri'&&hour>=17) && !(day==='Sun'&&hour<18)});
  }
  return hours.get(h);
}
const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;

// Partial UTC buckets, including H4 bars spanning a session break, are omitted.
export function aggregate(rows,step,width,now=Infinity){
  const out=[];
  let first,prev=-1,count=0;
  for(const r of rows){
    if(!Number.isSafeInteger(r.t)||r.t%step||r.t<=prev||
      ![r.o,r.h,r.l,r.c].every(x=>Number.isFinite(x)&&x>0)||
      r.h<Math.max(r.o,r.c)||r.l>Math.min(r.o,r.c)) throw Error('Invalid OHLC or timestamp '+r.t);
    prev=r.t;
    if(r.t+step>now||!session(r.t).open) continue;
    if(r.t%width===0){first={...r};count=1;}
    else if(first && first.t+count*step===r.t){
      first.h=Math.max(first.h,r.h);first.l=Math.min(first.l,r.l);first.c=r.c;count++;
    }else{first=null;continue;}
    if(count*step===width){out.push(first);first=null;}
  }
  return out;
}

// Trend requires fast/slow average alignment and price on the same side.
// Trigger is a sweep of the previous six bars followed by a directional close.
export function pattern(base,trend){
  const close=trend.map(x=>x.c);
  const slow=avg(close),fast=avg(close.slice(-4));
  const dir=fast>slow && close.at(-1)>fast?1:fast<slow && close.at(-1)<fast?-1:0;
  if(!dir) return null;
  const x=base.at(-1),range=x.h-x.l, prior=base.slice(-7,-1);
  const atr=avg(base.slice(1,-1).map((r,j)=>Math.max(r.h-r.l,Math.abs(r.h-base[j].c),Math.abs(r.l-base[j].c))));
  if(!atr||!range||range>2*atr||dir*(x.c-x.o)<=0) return null;
  const level=dir>0?Math.min(...prior.map(r=>r.l)):Math.max(...prior.map(r=>r.h));
  const tip=dir>0?x.l:x.h;
  if(dir*(level-tip)<0.05*atr || dir*(x.c-level)<=0 || dir*(x.c-tip)<0.65*range) return null;
  return {dir,level,risk:Math.max(atr,dir*(x.c-tip)+0.25*atr)};
}

export function scan(m15,name,cost,custom=null){
  const m=modes[name];
  if(!m||!Number.isFinite(cost)||cost<0) throw Error('Invalid mode or cost');
  const base=aggregate(m15,900,m.base),trend=aggregate(base,m.base,m.trend);
  const signals=[];
  let j=0,until=0,state='WARMUP';
  for(let i=15;i<base.length;i++){
    const at=base[i].t+m.base;
    while(j<trend.length && trend[j].t+m.trend<=at) j++;
    if(j<12) continue;
    state='WAIT';
    const local=session(at),utc=new Date(at*1000).getUTCHours();
    if(!local.open || at<until || (!custom && name==='intraday' && (utc<7||utc>=17))) continue;
    const recent=base.slice(i-15,i+1), context=trend.slice(j-12,j);
    // Require the sweep window to be contiguous. Reject stale higher timeframe context.
    if(at-recent.at(-7).t!==7*m.base || at-context.at(-1).t>=2*m.trend ||
       at-context[0].t>12*m.trend+72*3600) continue;
    const p=custom?custom(recent,context,at):pattern(recent,context);
    if(!p||cost>0.12*p.risk) continue;
    let expires=at+m.hold;
    for(let t=at;t<=expires;t+=900){
      const {day,hour}=session(t);
      if(day==='Fri'&&hour===16){expires=t;break;}
    }
    while(expires>at && !session(expires-900).open) expires-=900;
    if(expires-at<m.hold/4) continue;
    const reference=base[i].c;
    signals.push({mode:name,at,expires,side:p.dir>0?'BUY':'SELL',reference,
      ...(custom?{breakLevel:p.level,...p.details}:{sweep:p.level}),stop:reference-p.dir*p.risk,target:reference+p.dir*m.rr*p.risk});
    state='CANDIDATE';
    until=expires;
  }
  return {signals,state,width:m.base,feedAt:m15.length?m15.at(-1).t+900:null,asOf:base.length?base.at(-1).t+m.base:null};
}

// Next M15 open. Conservative stop first on ambiguous bars, with adverse gap fills.
export function replay(s,byTime,cost,adjust=null){
  const buy=s.side==='BUY',d=buy?1:-1;
  const entry=byTime.get(s.at)?.o;
  if(entry==null) return {status:'missing'};
  if(Math.abs(entry-s.reference)>0.15*Math.abs(s.reference-s.stop)) return {status:'gap'};
  const exit=(status,px)=>({status,r:(d*(px-entry)-cost)/Math.abs(entry-s.stop)});
  let last,stop=s.stop;
  for(let t=s.at;t<s.expires;t+=900){
    if(!session(t).open) continue;
    const b=byTime.get(t);
    if(!b) return {status:'missing'};
    if(buy?b.l<=stop:b.h>=stop) return exit('stop',buy?Math.min(b.o,stop):Math.max(b.o,stop));
    if(buy?b.h>=s.target:b.l<=s.target) return exit('target',s.target);
    last=b.c;
    if(adjust) stop=adjust(s,b,entry,stop);
  }
  return exit('time',last);
}

export function snapshot(result,now){
  const age=now-result.asOf;
  const status=!session(now).open?'CLOSED':!result.asOf||age<0||age>=result.width||now-result.feedAt>=900?'STALE':
    result.state==='CANDIDATE'&&age>=120?'WAIT':result.state;
  return {status,asOf:result.asOf,candidate:status==='CANDIDATE'?result.signals.at(-1):null};
}

