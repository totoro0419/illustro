// Run against a production preview with a fresh Chromium profile.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:390,height:800},hasTouch:true,locale:'ja-JP'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.goto(process.argv[2]+'#settings');
  const option=id=>page.locator('#uiAccent input[value='+id+']');
  await option('amber').waitFor();
  await page.evaluate(()=>Promise.allSettled(document.getAnimations().filter(a=>
    Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished)));
  // Sample real touch, keyboard, press, release and cancellation. Include
  // changes between frames, when the old fixed-size jump was most obvious.
  const trace=async(id,action)=>{
    const radio=option(id);
    await radio.evaluate(input=>{
      const mark=input.nextElementSibling;
      const samples=window.samples=[];
      const sample=()=>{
        const css=getComputedStyle(mark);
        samples.push({scale:parseFloat(css.scale)||1,outline:css.outlineColor,y:input.getBoundingClientRect().top});
      };
      window.watch=new AbortController();
      for(const name of ['pointerup','change'])input.addEventListener(name,sample,{signal:window.watch.signal});
      const step=()=>{sample();window.frame=requestAnimationFrame(step);};
      step();
    });
    await action(radio);
    const data=await radio.evaluate(async input=>{
      const mark=input.nextElementSibling;
      await new Promise(requestAnimationFrame);
      await Promise.allSettled(mark.getAnimations().map(a=>a.finished));
      await new Promise(requestAnimationFrame);
      cancelAnimationFrame(window.frame);window.watch.abort();
      return window.samples;
    });
    const values=data.map(s=>s.scale);
    assert(Math.min(...values)>=.93&&Math.max(...values)<=1,JSON.stringify(values));
    assert.equal(values.at(-1),1);
    assert(data.every(s=>Math.abs(s.y-data[0].y)<1),'moving target '+id);
    return {values,colors:new Set(data.map(s=>s.outline)).size};
  };
  const tap=await trace('blue',r=>r.tap());
  assert(tap.colors>2,'selection ring did not interpolate');
  const key=await trace('green',()=>option('blue').press('ArrowRight'));
  assert.equal(Math.min(...key.values),1);
  assert(key.colors>2);
  const hold=cancel=>async radio=>{
    const r=await radio.boundingBox();
    await page.mouse.move(r.x+r.width/2,r.y+r.height/2);
    await page.mouse.down();
    await page.waitForFunction(input=>parseFloat(getComputedStyle(input.nextElementSibling).scale)<.945,await radio.elementHandle());
    if(cancel)await page.mouse.move(2,2);
    await page.mouse.up();
  };
  for(const [id,cancel] of [['rose',false],['rose',false],['mono',true]]){
    const {values}=await trace(id,hold(cancel));
    const release=values.slice(values.indexOf(Math.min(...values)));
    assert(release.some(v=>v>.95&&v<.999),'instant release '+id);
    assert(release.every((v,i)=>!i||v>=release[i-1]),'jump on release '+id);
    assert(await option('rose').isChecked());
  }
  // Reverse before the first transition ends. Compare the actual painted
  // ring and navigation stripe on both sides of the second selection.
  const reversal=await page.evaluate(()=>{
    const stripe=document.querySelector('#ihNavSettings');
    const radio=v=>document.querySelector('#uiAccent input[value='+v+']');
    const mark=radio('aurora').nextElementSibling;
    const read=()=>[getComputedStyle(mark).outlineColor,getComputedStyle(stripe,'::after').backgroundImage];
    const start=read();
    radio('aurora').click();
    const transitions=[...mark.getAnimations(),...stripe.getAnimations({subtree:true})];
    for(const a of transitions){a.pause();a.currentTime=a.effect.getTiming().duration*.45;}
    const mid=read();
    radio('blue').click();
    return {start,mid,resumed:read()};
  });
  for(let i=0;i<2;i++)assert.notEqual(reversal.mid[i],reversal.start[i]);
  assert.deepEqual(reversal.mid,reversal.resumed);
  const custom=await page.evaluate(()=>{
    const editor=document.querySelector('#uiAccent .accent-editor');
    const height=()=>editor.getBoundingClientRect().height;
    const slider=()=>editor.querySelector('input[type=range]').getBoundingClientRect().top;
    document.querySelector('#uiAccent input[value=custom]').click();
    const opening=editor.getAnimations().find(a=>a.transitionProperty==='height');
    opening.pause();
    opening.currentTime=opening.effect.getTiming().duration*.5;
    const mid=height(),top=slider();
    document.querySelector('#uiAccent input[value=rose]').click();
    return {mid,resumed:height(),total:editor.scrollHeight,top,next:slider(),inert:editor.inert};
  });
  assert(custom.mid>0&&custom.mid<custom.total);
  assert(Math.abs(custom.mid-custom.resumed)<1);
  assert.equal(custom.top,custom.next);
  assert(custom.inert);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>matchMedia('(prefers-reduced-motion:reduce)').matches&&
    getComputedStyle(document.querySelector('#uiAccent .accent-options i')).transitionProperty==='none');
  await option('amber').tap();
  assert.equal(await page.locator('#uiAccent').evaluate(e=>e.getAnimations({subtree:true}).length),0);
  assert.deepEqual(errors,[]);
  console.log('Theme tap, keyboard, hold, reselect, cancelled press, interrupted Aurora, reduced motion OK');
}finally{await browser.close();}
