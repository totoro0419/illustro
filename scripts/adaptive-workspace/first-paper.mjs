// Verify actual browser pixels independently of the selected transparent
// layer. An ordinary blank unified scene needs no GPU viewport bitmap.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);url.search='?perf=1&diagnostics=1';url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
 args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'}),errors=[];
 page.setDefaultTimeout(60000);
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url.href);
 const click=id=>page.locator('#'+id).evaluate(el=>el.click());
 await click('ihStart');
 for(const k of ['Width','Height'])await page.locator('#ihNew'+k).evaluate(e=>{
   e.value='1200';e.dispatchEvent(new Event('input',{bubbles:true}));
 });
 await click('ihTransparent');await click('ihNewCreate');
 await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&
   document.querySelector('#canvas').dataset.backend==='WebGL2');
 const canvas=page.locator('#canvas'),box=await canvas.boundingBox();
 const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
 const revision=()=>canvas.getAttribute('data-revision-id');
 const sample=async()=>{
  const png=await page.screenshot({clip:{x:x-8,y:y-8,width:16,height:16}});
  const minGreen=await page.evaluate(async data=>{
   const im=new Image();im.src='data:image/png;base64,'+data;await im.decode();
   const ctx=new OffscreenCanvas(16,16).getContext('2d');ctx.drawImage(im,0,0);
   return Math.min(...ctx.getImageData(0,0,16,16).data.filter((_,i)=>i%4===1));
  },png.toString('base64'));
  const alpha=await page.evaluate(async()=>{
   const {controller,renderer}=window.__illustroPerformance.probe();
   const surfaceKey=controller.selectedLayer.surface.descriptor.surfaceId;
   const block=await renderer.call('pixelArea',{x:598,y:598,width:5,height:5,surfaceKey});
   return Math.max(...block.filter((_,i)=>i%4===3));
  });
  return {minGreen,alpha};
 };
 const idle=async old=>page.waitForFunction(id=>{
  const c=document.querySelector('#canvas').dataset;
  return c.revisionId!==id&&c.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy()&&
    !document.querySelector('.illustro-stroke-overlay');
 },old);
 const blank=await sample(),initial=await revision();
 assert.deepEqual(blank,{minGreen:255,alpha:0});
 const gate=value=>page.evaluate(v=>window.__illustroPerformance.probe().renderer.call('gate',v),value);
 await gate('picture');
 let held;
 try{
  await page.mouse.move(x-42,y);await page.mouse.down();
  await page.mouse.move(x+42,y,{steps:6});await page.mouse.up();
  await page.waitForFunction(async()=>(await window.__illustroPerformance.probe().renderer.call('inspect')).gates.held==='picture');
  held=await sample();
  assert.ok(held.minGreen<180&&held.alpha>80,JSON.stringify(held));
 }finally{await gate(false);}
 await idle(initial);
 const ink=await sample(),drawn=await revision();
 assert.ok(ink.minGreen<180&&ink.alpha>80,JSON.stringify(ink));
 await click('undo');await idle(drawn);
 assert.equal(await revision(),initial);
 assert.deepEqual(await sample(),blank);
 await click('redo');await idle(initial);
 assert.equal(await revision(),drawn);
 assert.deepEqual(await sample(),ink);
 assert.deepEqual(errors,[]);
 console.log({blank,held,ink,undoRedo:'exact'});
}finally{await browser.close();}
