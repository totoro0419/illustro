// Run against a built adaptive workspace URL. All works live in a fresh context.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);
url.search='?perf=1&backend=webgl2';
url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1200,height:816}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#ihStart');
  await page.evaluate(()=>{
    const el=id=>document.getElementById(id);
    el('ihStart').click();
    el('ihCanvasSetup').open=true;
    for(const [key,value] of [['Width',1536],['Height',1024]]){
      const input=el('ihNew'+key);
      input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    el('ihTransparent').click();el('ihNewEmptyLayers').checked=false;el('ihNewCreate').click();
  });
  await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  const canvas=page.locator('#canvas');
  // This test holds GPU-only commands. Startup paper accepts ink before
  // that port exists; first-wet.mjs verifies that separate interval.
  await page.waitForFunction(()=>document.querySelector('#canvas').dataset.backend==='WebGL2');
  assert.equal(await canvas.getAttribute('data-backend'),'WebGL2');
  const box=await canvas.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  const gate=value=>page.evaluate(v=>window.__illustroPerformance.probe().renderer.call('gate',v),value);
  let count=0;
  for(const kind of ['formal','picture']){
    await gate(kind);
    try{
      await page.mouse.move(x-45,y-40);await page.mouse.down();
      await page.mouse.move(x+38,y-31,{steps:6});await page.mouse.up();
      await page.waitForFunction(async k=>(await window.__illustroPerformance.probe().renderer.call('inspect')).gates.held===k,kind);
      const top=kind==='formal'?20:80;
      await page.mouse.move(x-130,y+top);await page.mouse.down();
      await page.mouse.move(x+125,y+top+24,{steps:12});
      await page.waitForFunction(()=>{
        const layers=[...window.__illustroPerformance.probe().renderer.layers.values()];
        return layers.length===2&&layers.every(({element,pages})=>element.isConnected&&
          getComputedStyle(element).display!=='none'&&[...pages.values()].some(ctx=>
            ctx.getImageData(0,0,256,256).data.some((v,i)=>i%4===3&&v)));
      },null,{timeout:3000});
      assert.equal(await page.evaluate(async()=>(await window.__illustroPerformance.probe().renderer.call('inspect')).gates.held),kind);
      await page.mouse.up();
    }finally{await gate(false);}
    count+=2;
    await page.waitForFunction(n=>!window.__illustroPerformance.isDrawingBusy()&&
      document.querySelector('#canvas').dataset.committedStrokes===String(n)&&
      document.querySelector('#saveState').dataset.autosavePending==='false'&&
      !document.querySelector('.illustro-stroke-overlay'),count);
    console.log(kind,'both strokes visible during hold, released and saved',count);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
