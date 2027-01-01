// Exercise real disclosure layout, including margins, on an isolated preview.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const p=await browser.newPage({viewport:{width:390,height:800},locale:'ja-JP',hasTouch:true});
  p.setDefaultTimeout(12000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(process.argv[2]+'#settings');
  const language='details:has(> #ihLanguageSettings)';
  await p.locator(language).waitFor();
  const idle=()=>p.waitForFunction(()=>!document.getAnimations().some(a=>
    a.playState==='running'&&Number.isFinite(a.effect.getComputedTiming().endTime)));
  await idle();

  // The frame (summary, borders and padding) must stay the same height.
  // A margin escaping the interpolated box violates this even at low FPS.
  const check=async selector=>{
    const result=await p.locator(selector).evaluate(async box=>{
      const head=box.querySelector('summary');
      const frame=()=>new Promise(requestAnimationFrame);
      const sample=()=>{
        const rect=box.getBoundingClientRect();
        const inner=parseFloat(getComputedStyle(box,'::details-content').height)||0;
        return {height:rect.height,frame:rect.height-inner,offset:head.getBoundingClientRect().top-rect.top};
      };
      const toggle=async()=>{
        await frame();
        const samples=[sample()];
        head.click();samples.push(sample());
        const start=performance.now();
        do{await frame();samples.push(sample());}while(performance.now()-start<360);
        return samples;
      };
      return [await toggle(),await toggle()];
    });
    const [opening,closing]=result;
    const start=opening[0],end=opening.at(-1);
    assert(end.height>start.height,selector+' did not open');
    assert(Math.abs(closing.at(-1).height-start.height)<.5,selector+' did not close');
    for(const samples of result){
      assert(samples.some(v=>v.height>start.height&&v.height<end.height),selector+' skipped intermediate layout');
      for(const v of samples){
        assert(Math.abs(v.frame-start.frame)<.5,selector+' margin jumped '+(v.frame-start.frame)+'px');
        assert(Math.abs(v.offset-start.offset)<.5,selector+' summary moved inside the frame');
      }
    }
    console.log(selector,start.height,end.height);
  };
  for(const selector of [language,'#ihColorSettings','details:has(> #ihCornerSettings)','details:has(> #ihShortcutSettings)','#ihStorage'])await check(selector);
  await p.setViewportSize({width:1280,height:800});
  await check(language);
  const reversed=await p.locator(language).evaluate(async box=>{
    const head=box.querySelector('summary'),height=()=>box.getBoundingClientRect().height;
    const start=height();
    head.click();
    const until=performance.now()+450;
    while(height()===start&&performance.now()<until)await new Promise(requestAnimationFrame);
    const mid=height();head.click();
    return {start,mid,after:height()};
  });
  assert(reversed.mid>reversed.start&&Math.abs(reversed.mid-reversed.after)<.5);
  await p.emulateMedia({reducedMotion:'reduce'});
  const head=p.locator(language+' > summary');
  await head.press('Enter');
  assert.equal(await head.evaluate(s=>getComputedStyle(s.parentElement,'::details-content').transitionProperty),'none');
  await head.press('Space');
  await p.emulateMedia({reducedMotion:'no-preference'});

  await p.click('#ihNavHome');await p.click('#ihStart');await idle();
  await check('#ihAdvanced');
  await p.click('#ihNewCreate');
  await p.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  await p.click('#studioSettings');await idle();
  await check('#studioInput');
  await p.click('#brushPage');await p.click('.brush-detail-open');await idle();
  const brush=p.locator('.brushSection > summary').nth(1);
  await brush.scrollIntoViewIfNeeded();
  const jump=await brush.evaluate(async s=>{
    const view=s.closest('.workspace-details-body');
    await new Promise(requestAnimationFrame);
    const start=view.scrollTop;s.click();
    await new Promise(requestAnimationFrame);
    // A shrinking list may clamp scrollTop down. A jump up towards
    // the previous, fully expanded sibling's height is the regression.
    return view.scrollTop-start;
  });
  assert(jump<=1,'brush auto-scroll jumped '+jump+'px');
  assert.deepEqual(errors,[]);
  console.log('Disclosure bounds, interrupted opening, keyboard, reduced motion and brush scroll OK');
}finally{await browser.close();}
