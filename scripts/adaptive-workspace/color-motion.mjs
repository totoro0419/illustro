// Run against a disposable adaptive build with no artwork in the profile.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true});
 const errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 page.setDefaultTimeout(18000);
 await page.goto(process.argv[2]+'#home');
 const click=s=>page.locator(s).first().click();
 for(const s of ['#ihStart','[data-ih-preset="512x384"]','#ihNewCreate'])await click(s);
 await page.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
 await click('#studioLayerTarget');await click('#colorPage');
 const idle=()=>page.waitForFunction(()=>!document.getAnimations().some(a=>/^illustro-(group|panel|underline|swipe|sequence|sheet)$/.test(a.id)));
 await idle();
 const cdp=await page.context().newCDPSession(page);
 const wheel=page.locator('#colorOrbitWheel');
 const read=async()=>Number(await wheel.getAttribute('aria-valuenow'));
 const hex=page.locator('#colorHex');
 await hex.fill('#ff0000');await hex.press('Enter');
 const b=await wheel.boundingBox();
 const touch=(type,dx=0)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:['touchCancel','touchEnd'].includes(type)?[]:[
  {x:b.x+b.width*100/320+dx,y:b.y+b.height*110/160}]});
 await touch('touchStart');await touch('touchMove',8);
 await page.waitForFunction(()=>document.querySelector('#colorOrbitWheel').getAttribute('aria-valuenow')==='9');
 const drag=await read();
 await touch('touchEnd');
 assert.equal(await read(),drag,'a short drag must not be reinterpreted as a tap');
 assert.equal(await page.inputValue('#colorSlider0'),await page.inputValue('#colorNumber0'));
 const selected=await hex.inputValue();
 await touch('touchStart');await touch('touchMove',39);await touch('touchCancel');
 await idle();assert.equal(await hex.inputValue(),selected);
 await touch('touchStart');await touch('touchEnd');
 assert(Math.abs(await read()-38)<2,'a real tap selects the hue under the finger');
 console.log('Orbit drag, tap, cancel and numeric values OK');
 // Sample both pages in the same task so slow test hosts cannot miss an intermediate frame.
 const gesture=async(model,dx,reverse=false)=>page.evaluate(async({model,dx,reverse})=>{
  const bar=document.querySelector(model?'.color-models':'.color-mode-switch');
  const stage=document.querySelector(model?'.color-model-swipe-stage':'.color-swipe-stage');
  const visible=()=>document.querySelector(model?'#colorValueChannels':'.color-swipe-stage>section:not([hidden])');
  const send=(type,x)=>bar.dispatchEvent(new PointerEvent('pointer'+type,{pointerId:111,bubbles:true,cancelable:true,isPrimary:true,clientX:x,clientY:22}));
  const x=el=>el.getBoundingClientRect().x;
  const flights=()=>stage.getAnimations({subtree:true}).filter(a=>a.id==='illustro-swipe');
  const start=x(visible());
  send('down',150);send('move',150+dx);
  const before=x(visible());
  send('up',150+dx);
  await Promise.resolve();
  const pair=flights();
  const sample=t=>{
   for(const a of pair){a.pause();a.currentTime=a.effect.getTiming().duration*t;}
   return pair.map(a=>a.effect.target.getBoundingClientRect()).sort((a,b)=>a.x-b.x).map(r=>[r.x,r.right,r.height]);
  };
  const initial=sample(0),mid=sample(.45),at=x(visible());
  let jump=0;
  if(reverse==='tap'){
   const goingBack=document.querySelector(model?'#colorModelHSV':'#colorShowColor');
   const initialLeft=mid[0][0];
   goingBack.click();
   jump=x(visible())-initialLeft;
  }else if(reverse){
   send('down',110);send('move',110-dx);
   jump=x(visible())-at+dx;
   send('up',110-dx);
  }
  for(const a of flights())a.finish();
  return {initial,mid,start,before,jump,selected:bar.querySelector('[aria-selected=true]').id};
 },{model,dx,reverse});
 for(const width of [1280,390]){
  if(width===390){
   await page.setViewportSize({width,height:844});
   await page.waitForFunction(()=>document.body.classList.contains('workspace-sheet'));
   if(!await wheel.isVisible()){await click('#studioColor');if(await page.isVisible('#quickColorPanel'))await click('#quickColorPanel');}
   await wheel.waitFor({state:'visible'});await idle();
  }
  for(const model of [false,true]){
   const first=model?'colorModelHSV':'colorShowColor',next=model?'colorModelRGB':'colorShowPalette';
   for(const [dx,reverse,expected] of [[-96,'tap',first],[-96,true,first],[-96,false,next],[96,false,first],[-18,false,first]]){
    const r=await gesture(model,dx,reverse);
    console.log(width,model,dx,reverse,r.selected);
    assert.equal(r.selected,expected);
    assert(Math.abs(r.jump)<1,'interrupted page jumped on re-grab');
    assert(r.initial.some(a=>Math.abs(a[0]-r.before)<1),'outgoing page disappeared');
    for(const rects of [r.initial,r.mid]){
     assert.equal(rects.length,2);
     assert(Math.abs(rects[0][1]-rects[1][0])<1,'gap in the moving strip');
     assert(rects.every(row=>row[2]>0));
     if(model)assert(Math.abs(rects[0][2]-rects[1][2])<1,'preview has a different row layout');
    }
    await idle();
    assert.equal(await page.evaluate(()=>document.getAnimations().filter(a=>a.id==='illustro-swipe').length),0);
    assert.equal(await page.locator('.swiping,[data-swipe-preview],.color-model-preview:not([hidden])').count(),0);
   }
  }
 }
 await page.emulateMedia({reducedMotion:'reduce'});
 for(const dx of [-96,96])assert.equal((await gesture(false,dx)).mid.length,0);
 assert.deepEqual(errors,[]);
 console.log('Both page pairs, reversal, cancellation, reduced motion OK');
}finally{await browser.close();}
