import assert from 'node:assert/strict';
import {schedule} from '../phase8-shadow/engine.mjs';
import {enter,settle,validate,processBatch} from './ticks.mjs';
const at=Date.UTC(2026,11,17,14)/1000,ms=at*1000+3000;
const data={demo:true,server:'Exness-MT5Trial17',symbol:'XAUUSDm',ticks:[[ms,100,100.2]]};
const q=validate(data,ms);
for(const patch of [{demo:false},{server:'Real'},{symbol:'XAUUSDc'},{ticks:[]},
  {ticks:[[ms,100]]},{ticks:[[ms,100,99]]},{ticks:[[ms+5000,99,100]]},
  {ticks:[[ms,99,100],[ms-1,99,100]]},{ticks:[[ms-16000,99,100]]}]){
  assert.throws(()=>validate({...data,...patch},ms));
}
const base={previous:{quote:q,bar:at},now:ms+4000,started:at-30,data,macro:[],orders:[]};
assert.throws(()=>processBatch(base),/replay/);
for(const d of [1,-1]){
 const diag={regular:true,parent:true,nyMorning:true,reason:'ready',dir:d,risk:5,side:d===1?'BUY':'SELL',reference:100,expires:at+14400};
 const {changes}=schedule(at,diag,{},new Set());
 const [x,z,a,t]=changes.map(s=>enter(s,q));
 assert.equal(x.entry,d===1?100.2:100);
 assert.equal(enter(changes[0],{ms,bid:101,ask:101.1}).status,'gap');
 assert.equal(enter(changes[0],{ms,bid:99.7,ask:100.4}).status,'gap');
 const tick=(points,i=1)=>[ms+i,100+d*points-(d===1?0:.2),100+d*points+(d===1?.2:0)];
 const target=tick(11,2),stop=tick(-6,3);
 assert.equal(settle(x,[tick(9.9)]).status,'open');
 assert.equal(settle(x,[target,stop]).status,'target');
 assert.equal(settle(x,[stop,target]).status,'stop');
 assert.equal(settle(z,[target]).status,'open');
 assert.equal(settle(z,[tick(15)]).status,'target');
 assert.equal(settle(t,[target]).status,'target');
 assert.equal(settle(a,[tick(5)]).status,'partial');
 const partial=settle(a,[tick(5),target]);
 assert(Math.abs(partial.net-(d===1?7.3/5.2:1.5))<1e-9);
 assert.equal(settle(t,[[t.expires*1000,99.8,100]]).status,'time');
 const process=ticks=>processBatch({...base,data:{...data,ticks},orders:[x]}).changes[0];
 assert.equal(process([target]).status,'missing');
 assert.equal(process([target]).net,null);
 assert.equal(process([...data.ticks,target,stop]).status,'target');
}
const mk=(n,step)=>Array.from({length:n},(_,i)=>[at-(n-i)*step,100,101,99,100]);
const run=processBatch({...base,data:{...data,m5:mk(20,300),m15:mk(400,900)},previous:{}});
assert.equal(run.info.bar,at);
assert.equal(run.info.why.X,'retest');
assert.deepEqual(run.changes,[]);
assert.equal(processBatch({...base,previous:{},started:at+1}).info.bar,undefined);
console.log('Phase 9 broker identity, time, cutoff, replay, spread, gaps, X/Z/AA/T both sides and tick order passed');
