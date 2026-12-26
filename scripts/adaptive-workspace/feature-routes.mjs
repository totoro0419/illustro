// Check the historical shortcuts against the actual search UI in a blank
// document. A returned label is not evidence that every operation works.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const [url,out]=process.argv.slice(2);
const vocabulary=JSON.parse(readFileSync('apps/editor/src/ui/searchVocabulary.json','utf8'));
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',reducedMotion:'reduce'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(url+'#home');await p.click('#ihStart');await p.click('#ihNewCreate');
 await p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
 await p.keyboard.press('Control+k');
 const input=p.locator('#commandSearchDialog input');await input.waitFor();
 const result=await input.evaluate((field,records)=>{
   const all={};
   for(const [route,text] of Object.entries(records)){
     const keys=text.match(/CAP-\d+/g)??[];
     if(!keys.length)continue;
     field.value=keys[0];field.dispatchEvent(new Event('input',{bubbles:true}));
     const rows=Array.from(document.querySelectorAll('.c04-command-run'));
     all[route]={keys,labels:rows.map(r=>r.querySelector('strong').textContent),enabled:rows.some(r=>!r.disabled),
       reason:rows[0]?.querySelector('small')?.textContent??''};
   }
   return all;
 },vocabulary);
 writeFileSync(out,JSON.stringify(result,null,2));
 const rows=Object.values(result);
 console.log(rows.length,rows.filter(r=>r.labels.length>0).length,'found',rows.filter(r=>r.enabled).length,'enabled');
 console.log('missing',Object.keys(result).filter(k=>!result[k].labels.length));
 assert.deepEqual(errors,[]);
}finally{await browser.close()}
