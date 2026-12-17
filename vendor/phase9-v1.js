// Phase 9 • read-only, admin-only. No broker or messaging clients.
(()=>{
  const host=document.getElementById('phase9');
  if(!host||host.shadowRoot)return;
  const root=host.attachShadow({mode:'open'});
  let busy=false,last=0,owner='',lang='',historyOpen=false,limit=12;
  const models=['X','Z','AA','T'];
  const titles={X:'M5 · 2R',Z:'M5 · 3R',AA:'50% @ 1R · 2R',T:'New York · 2R'};
  const css=`<style>
   :host([hidden]){display:none}:host{display:block;margin:18px 0;scroll-margin-top:90px;color:#e2ebf7;font:14px/1.65 Inter,"Kantumruy Pro",system-ui,sans-serif;min-width:0}
   *{box-sizing:border-box}.wrap{background:linear-gradient(120deg,#10242c,#10192b 55%);border:1px solid #294451;border-radius:18px;padding:clamp(14px,2.5vw,25px)}
   .row{display:flex;gap:12px;align-items:center;flex-wrap:wrap;justify-content:space-between}
   h2{margin:3px 0;font-size:clamp(18px,3vw,23px);letter-spacing:-.4px}small,p{color:#a7bdd0;font-size:12px;margin:5px 0}
   strong,.up{color:#58ebba}.down{color:#ff9d96}.gold{color:#ffd487}button{border:1px solid #3a5068;color:inherit;background:#17293f;cursor:pointer;border-radius:9px;padding:7px 13px;font:inherit}
   button:hover,button:focus-visible{border-color:#58ebba}.scroll{overflow-x:auto}table{width:100%;text-align:right;white-space:nowrap;border-collapse:collapse;font-variant-numeric:tabular-nums}
   th,td{padding:10px 9px;border-bottom:1px solid #ffffff14}th{font-size:12px;font-weight:500;color:#a7bdd0}td:first-child,th:first-child{text-align:left;padding-left:0}
   details{margin-top:14px;border-top:1px solid #ffffff21;padding-top:10px}summary{cursor:pointer;font-weight:600}
   .why{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,215px),1fr));gap:8px;margin-top:14px}.why div{padding:9px 12px;background:#06111c70;border-radius:10px;font-size:13px}
   .prices{justify-content:flex-start;gap:clamp(14px,5vw,60px);padding:9px 0;font-size:clamp(15px,3vw,22px);font-variant-numeric:tabular-nums}.tag{font-size:11px;letter-spacing:1.5px;font-weight:750}.note{background:#ffbc4411;color:#ffda9a;padding:8px 12px;border-radius:9px;margin:12px 0}
   @media(max-width:560px){td,th{font-size:12px;padding:8px 5px}.why{grid-template-columns:1fr 1fr}.why div{padding:8px}}
  </style>`;
  const fmt=v=>Number.isFinite(v)?v.toFixed(2):'—';
  const time=t=>t?new Date(typeof t==='number'?t*1000:t).toISOString().slice(0,16).replace('T',' '):'—';
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const money=v=>'<b class="'+(v>0?'up':v<0?'down':'')+'">'+(v>0?'+':'')+fmt(v)+'</b>';
  function summary(rows){
    let total=0,peak=0,dd=0,gain=0,loss=0,wins=0,n=0;
    for(const r of rows.slice().reverse()){
      if(!Number.isFinite(r.net))continue;
      n++;total+=r.net;
      if(r.net>0){gain+=r.net;wins++}else loss-=r.net;
      peak=Math.max(peak,total);dd=Math.max(dd,peak-total);
    }
    return [n,n?100*wins/n:null,n?total:null,loss?gain/loss:null,n?dd:null];
  }
  function render(m,rows){
    const tr=(en,km)=>lang==='km'?km:en;
    const info=m.info||{},q=info.quote||{};
    const stale=!q.ms||Date.now()-q.ms>45000||Date.now()<q.ms-5000;
    const price=x=>Number.isFinite(x)?x.toFixed(3):'—';
    const stamp=ms=>ms?new Date(ms).toISOString().slice(0,19).replace('T',' '):'—';
    const label={
      session:tr('Outside session','ក្រៅម៉ោង'),ny:tr('Waiting for New York','រង់ចាំម៉ោង New York'),
      retest:tr('No confirmed M5 retest','មិនទាន់មាន M5 Retest'),
      candles:tr('Incomplete candles','ទិន្នន័យទៀនមិនគ្រប់'),risk:tr('Stop too close for cost','ចម្ងាយ SL តូចពេក'),
      macro:tr('Waiting for yield data','រង់ចាំទិន្នន័យ US10Y'),yield:tr('Yield filter','US10Y មិនស្រប'),
      h4:tr('H4 direction not aligned','ទិស H4 មិនស្រប'),reserved:tr('Setup window reserved','រង់ចាំចប់វគ្គមុន'),
      occupied:tr('Tracking prior setup','តាមដាន Signal មុន'),ready:tr('Paper signal recorded','បានកត់ត្រា Paper Signal'),
      stale:tr('Waiting for fresh M5 data','រង់ចាំតម្លៃ M5 ថ្មី'),late:tr('Scan arrived late','ស្កេនយឺត'),
      pending:tr('Waiting for simulated fill','រង់ចាំតម្លៃចូល'),open:tr('Open','កំពុងបើក'),partial:tr('50% closed','បិទ 50%'),
      stop:'SL',target:'TP',time:tr('Time exit','ផុតម៉ោង'),missing:tr('Missing ticks','បាត់ទិន្នន័យ Tick'),gap:tr('Entry gap or spread','តម្លៃលោត ឬ Spread ធំ')
    };
    const active=r=>['pending','open','partial'].includes(r.status);
    const tbl=()=>'<div class="scroll"><table><thead><tr><th>Model</th><th>'+tr('Closed','បានបិទ')+'</th><th>'+tr('Open','បើក')+'</th><th>'+tr('Excluded','ដកចេញ')+'</th><th>Win %</th><th>Net R</th><th>PF</th><th>DD R</th></tr></thead><tbody>'+models.map(k=>{
      const [n,w,r,p,d]=summary(rows.filter(s=>s.model===k));
      return '<tr><td><b>'+k+'</b></td><td>'+n+'</td><td>'+rows.filter(s=>s.model===k&&active(s)).length+'</td><td>'+rows.filter(s=>s.model===k&&['gap','missing'].includes(s.status)).length+'</td><td>'+(w==null?'—':w.toFixed(1))+'</td><td>'+money(r)+'</td><td>'+fmt(p)+'</td><td>'+fmt(d)+'</td></tr>';
    }).join('')+'</tbody></table></div>';
    const scroll=root.querySelector('#ledger')?.scrollLeft||0;
    const paused=stale||['late','stale','macro','candles'].includes(info.health);
    const status=stale?tr('No fresh quote · check Mac and MT5','គ្មានតម្លៃថ្មី · ពិនិត្យ Mac និង MT5'):paused?label[info.health]:info.bar?tr('Monitoring','កំពុងតាមដាន'):tr('Starting','កំពុងចាប់ផ្ដើម');
    root.innerHTML=css+'<div class="wrap"><div class="row"><div><strong class="tag">PHASE 9 · ADMIN · PAPER ONLY</strong><h2>XAUUSDm · MT5 Shadow</h2></div><button id="reload">↻ '+tr('Refresh','ផ្ទុកឡើងវិញ')+'</button></div>'+
      '<p>Exness-MT5Trial17 · Demo · <b class="'+(stale?'gold':'up')+'">'+(stale?status:tr('Receiving quotes','កំពុងទទួលតម្លៃ'))+'</b></p>'+
      '<div class="row prices">'+[['Bid',q.bid],['Ask',q.ask],['Spread',q.ask-q.bid]].map(([k,v])=>'<div><small>'+k+'</small><br><b>'+price(v)+'</b></div>').join('')+'</div>'+
      '<p>'+tr('Last tick','Tick ចុងក្រោយ')+' '+stamp(q.ms)+' UTC · M5 '+time(info.bar)+' UTC · '+status+'</p>'+
      '<p>'+tr('Started','ចាប់ផ្ដើម')+' '+time(m.started_at)+' UTC · US10Y '+time(info.macroDate).slice(0,10)+' · '+tr('Feed breaks','ដាច់ទិន្នន័យ')+' '+Number(info.breaks||0)+' · '+tr('Missed M5','ខកខាន M5')+' '+Number(info.missed||0)+'</p>'+
      tbl()+'<div class="why">'+models.map(k=>{
        const live=rows.find(r=>r.model===k&&active(r));
        const reason=live?esc(live.side)+' · '+label[live.status]:paused?status:label[info.why?.[k]]||'—';
        return '<div><strong>'+k+'</strong> · '+titles[k]+'<br>'+reason+'</div>';
      }).join('')+'</div><p>'+tr('Closed trades only. BUY at Ask, exit at Bid. SELL at Bid, exit at Ask. Spread included, no commission or swap. Missing ticks and rejected entries excluded.','គិតតែ Trade បិទរួច។ BUY ចូល Ask ចេញ Bid។ SELL ចូល Bid ចេញ Ask។ គិត Spread រួច លើកលែង Commission និង Swap។ ដកចេញ Trade ដែលបាត់ Tick ឬត្រូវបានបដិសេធពេលចូល។')+'</p>'+
      '<details id="history" '+(historyOpen||rows.some(active)?'open':'')+'><summary>'+tr('Paper history','ប្រវត្តិ Paper Trade')+' · '+rows.length+'</summary>'+
      (rows.length?'<div class="scroll" id="ledger"><table><thead><tr><th>UTC</th><th>Model</th><th>Side</th><th>Entry UTC</th><th>Spread</th><th>Entry</th><th>SL</th><th>TP1</th><th>TP</th><th>RR</th><th>Status</th><th>Exit</th><th>Net R</th></tr></thead><tbody>'+rows.slice(0,limit).map(r=>'<tr>'+[time(r.at),esc(r.model),esc(r.side),stamp(r.entryQuote?.ms),price(r.entryQuote?.ask-r.entryQuote?.bid),price(r.entry),price(r.stop),price(r.tp1),price(r.target),'1:'+Number(r.rr),(r.partial?'½ · ':'')+(label[r.status]||'—'),price(r.exit),money(r.net)].map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>': '<p>'+tr('No forward signals yet.','មិនទាន់មាន Forward Signal។')+'</p>')+
      (rows.length>limit?'<button id="more">'+tr('Show more','បង្ហាញបន្ថែម')+'</button>':'')+'</details>'+
      '</div>';
    root.querySelector('#reload').onclick=()=>refresh(true);
    root.querySelector('#history').ontoggle=e=>{historyOpen=e.target.open};
    if(root.querySelector('#ledger'))root.querySelector('#ledger').scrollLeft=scroll;
    if(root.querySelector('#more'))root.querySelector('#more').onclick=()=>{limit+=30;historyOpen=true;render(m,rows)};
  }
  async function refresh(force=false){
    const uid=typeof currentUser!=='undefined'&&currentUser?.id;
    const ok=uid&&typeof Prem!=='undefined'&&Prem.admin&&typeof supabaseClient!=='undefined'&&supabaseClient;
    if(!ok||owner!==uid){host.hidden=true;root.replaceChildren();owner=ok?uid:'';last=0}
    if(!ok||busy||document.hidden)return;
    const next=document.documentElement.lang;
    if(!force&&lang===next&&Date.now()-last<15000)return;
    busy=true;last=Date.now();lang=next;
    try{
      const {data:m,error}=await supabaseClient.from('phase9_monitor').select('started_at,checked_at,info').eq('id',1).maybeSingle();
      if(error)throw error;
      if(!m){host.hidden=true;return}
      const rows=[];
      for(let i=0;;i+=500){
        const r=await supabaseClient.from('phase9_paper').select('trade').order('at',{ascending:false}).order('model').range(i,i+499);
        if(r.error)throw r.error;
        rows.push(...r.data.map(x=>x.trade));
        if(r.data.length<500)break;
      }
      if(currentUser?.id!==uid||!Prem.admin)return;
      const first=host.hidden;render(m,rows);host.hidden=false;
      if(first&&location.hash==='#phase9')host.scrollIntoView();
    }catch{
      if(owner===uid){root.innerHTML=css+'<p class="wrap">Phase 9 · '+(lang==='km'?'មិនអាចផ្ទុកទិន្នន័យបាន។':'Unable to load paper results. Retrying shortly.')+'</p>';host.hidden=false}
    }finally{busy=false}
  }
  setInterval(()=>refresh(),2500);
  document.addEventListener('visibilitychange',()=>refresh(true));
  refresh();
})();
