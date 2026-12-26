// Optional comparison on an isolated static server. User marks and paint time
// differ: this measures the layout work to home and actual click handlers.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const [before,after]=process.argv.slice(2);
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--disable-gpu','--disable-dev-shm-usage']});
const trials=[];
try{
 for(const version of [0,1,1,0,0,1]){
  const page=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true,locale:'ja-JP',reducedMotion:'reduce'});
  const session=await page.context().newCDPSession(page);
  await session.send('Performance.enable');
  await page.addInitScript(()=>{
    window.readyHome=null;
    const watch=new MutationObserver(()=>{
      if(document.querySelector('#ihStart')&&document.readyState!=='loading'&&document.querySelector('#ihStart').getClientRects().length){
        watch.disconnect();
        requestAnimationFrame(()=>{window.readyHome=performance.now()});
      }
    });
    watch.observe(document,{subtree:true,childList:true});
  });
  await page.goto([before,after][version]+'#home',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.readyHome!==null);
  const {metrics}=await session.send('Performance.getMetrics');
  const val=k=>metrics.find(m=>m.name===k).value;
  const trial={version,homeRaf:Math.round(await page.evaluate(()=>window.readyHome)),
    layouts:val('LayoutCount'),styles:val('RecalcStyleCount'),
    layoutMs:Math.round(1000*(val('LayoutDuration')+val('RecalcStyleDuration')))};
  const click=id=>page.locator('#'+id).click();
  await click('ihStart');
  await page.evaluate(()=>document.getElementById('ihNewCreate').addEventListener('click',()=>{
    window.startNew=performance.now();
  },{once:true,capture:true}));
  await click('ihNewCreate');
  await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  trial.createMs=Math.round(await page.evaluate(()=>performance.now()-window.startNew));
  await page.evaluate(()=>{
    window.events=[];
    window.addEventListener('click',e=>{
      const begin=performance.now(),button=e.target.closest('button')?.id;
      // A native popover opens AFTER bubbling. Include that default action
      // and a frame for layout. This is not screen scan-out or thumbnail completion.
      const sample=[button];
      window.events.push(sample);
      window.addEventListener('click',()=>sample[1]=performance.now()-begin,{once:true});
      window.presented=new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        sample[2]=performance.now()-begin;resolve();
      })));
    },true);
  });
  for(let i=0;i<3;i++){
    for(const id of ['studioBrush','studioLayerTarget','studioColor']){
      await click(id);await page.evaluate(()=>window.presented);
      if(id!=='studioLayerTarget'){
        const selector=id==='studioBrush'?'#quickBrush:popover-open,.brush-catalog':'#quickColor:popover-open,#colorHex';
        assert(await page.locator(selector).evaluateAll(nodes=>nodes.some(n=>n.checkVisibility())),id);
      }
    }
  }
  const times=await page.evaluate(()=>window.events);
  assert.equal(times.length,9);
  trial.switchMs=times.map(([,v])=>v).sort((a,b)=>a-b).map(x=>Math.round(x*10)/10);
  for(const id of ['studioBrush','studioLayerTarget','studioColor'])
    trial[id+'FrameMs']=times.filter(([key])=>key===id).map(sample=>Math.round(sample[2]));
  console.log(JSON.stringify(trial));trials.push(trial);
  await page.context().close();
 }
 for(const v of [0,1]){
   const group=trials.filter(t=>t.version===v),result={};
   for(const key of Object.keys(group[0])){
     const values=group.flatMap(t=>t[key]).sort((a,b)=>a-b);
     result[key]=values[Math.floor(values.length/2)];
   }
   console.log('median',JSON.stringify(result));
 }
}finally{await browser.close();}
