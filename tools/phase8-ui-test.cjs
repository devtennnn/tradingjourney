const assert=require('node:assert/strict');
const {chromium}=require('/Users/macairm4/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const [lang,width] of [['km',390],['en',1280]]){
 const page=await browser.newPage({viewport:{width,height:820}});
 await page.setContent('<html lang="'+lang+'"><body style="background:#0c1523"><section hidden id="phase8"></section></body></html>');
 await page.evaluate(()=>{
   window.currentUser={id:'test'};window.Prem={admin:true};
   window.supabaseClient={from(name){return {select(){return this},eq(){return this},order(){return this},
     maybeSingle(){return {data:{checked_at:new Date().toISOString(),started_at:new Date().toISOString(),info:{bar:1,why:{X:'retest',Z:'yield',AA:'h4',T:'ny'}}}}},
     range(){return {data:[{trade:{at:1,model:'AA',side:'BUY',status:'partial',entry:110,partial:5,stop:100,tp1:120,target:130,rr:2}},{trade:{at:2,model:'X',side:'SELL',status:'target',entry:110,stop:120,target:90,net:1.94,rr:2}}]}}}}};
 });
 await page.addScriptTag({path:'vendor/phase8-v1.js'});
 await page.locator('#phase8').waitFor({state:'visible',timeout:4500});
 const ok=await page.evaluate(()=>{const h=document.querySelector('#phase8').shadowRoot;
 return h.textContent.includes('+1.94')&&h.querySelectorAll('table').length===3&&document.body.scrollWidth<=innerWidth});
 assert(ok);
 await page.evaluate(()=>{window.Prem.admin=false;document.dispatchEvent(new Event('visibilitychange'))});
 assert(!await page.locator('#phase8').isVisible());
 console.log(lang,width,'UI checks passed');
 await page.close();
 }
 }finally{await browser.close()}
})();
