// Sample actual browser animation geometry, including a reversal in the same
// frame. No sleeps or test-only timing changes in the application.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1120,height:800},locale:'ja-JP'});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(process.argv[2]+'#home');
  await page.waitForSelector('#ihStart');
  for(const width of [1120,390]){
    await page.setViewportSize({width,height:800});
    await page.waitForFunction(()=>!document.querySelector('.ih-marker'));
    const result=await page.evaluate(async()=>{
      const $=s=>document.querySelector(s);
      const read=selector=>{
        const {left,width}=$(selector).getBoundingClientRect();
        return [left,width];
      };
      const marker='.ih-nav>.ih-marker';
      const underline=()=>$(marker).getAnimations().find(a=>a.id==='illustro-underline');
      const content=selector=>$(selector).getAnimations().find(a=>a.id==='illustro-home-content');
      const start=read('#ihNavHome')[0]+14;
      $('#ihNavWorks').click();
      const opening=underline();
      const duration=opening.effect.getTiming().duration;
      opening.pause();opening.currentTime=duration*.18;
      const end=read('#ihNavWorks')[0]+14;
      const [mid,w]=read(marker);
      const heading=!!content('[data-ih-screen=works] .ih-page-top');
      $('#ihNavHome').click();
      const [next,nw]=read(marker);
      await underline().finished;
      const settled=!$(marker)&&getComputedStyle($('#ihNavHome'),'::after').opacity==='1';
      const slide=id=>{
        $(id).click();
        return content('#ihFeatureVisual').effect.getKeyframes()[0].translate;
      };
      const forward=slide('#ihFeatureNext'),back=slide('#ihFeaturePrev');
      $('#ihNavHelp').click();
      $('#ihTipChoices button:nth-child(2)').click();
      const category=!!$('#ihTipChoices>.ih-marker');
      $('#ihTipChoices button:first-child').click();
      $('#ihTips button:not([hidden]):not([aria-current=page])').click();
      const tip=!!$('#ihTips>.ih-marker'),detail=!!content('.ih-detail-copy');
      $('#ihNavSettings').click();
      const settings=!!content('.ih-settings-controls');
      await underline().finished;
      const first=read('#ihNavSettings');
      const active=getComputedStyle($('#ihNavSettings'),'::after');
      const fit=Math.abs(parseFloat(active.width)-(first[1]-28))<1;
      $('#ihNavHome').click();
      return {start,mid,end,jump:Math.abs(mid-next)+Math.abs(w-nw),heading,settled,forward,back,category,tip,detail,settings,fit};
    });
    console.log(width,result);
    assert(result.start<result.mid&&result.mid<result.end&&result.jump<1);
    assert(result.heading&&result.settled&&result.category&&result.tip&&result.detail&&result.settings&&result.fit);
    assert(parseFloat(result.forward)>0&&parseFloat(result.back)<0);
  }
  await page.setViewportSize({width:1120,height:800});
  for(const name of ['春','秋']){
    await page.click('#ihStart');
    await page.locator('[data-ih-preset="512x384"]').first().click();
    await page.fill('#ihNewName',name);
    await page.click('#ihNewCreate');
    await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
    await page.click('#home');
    await page.waitForSelector('#ihContinue:not([hidden])');
  }
  const gallery=await page.evaluate(()=>{
    document.querySelector('#ihNavWorks').click();
    return [...document.querySelectorAll('.ih-work-card')].map(el=>{
      const a=el.getAnimations().find(a=>a.id==='illustro-card-entry');
      return [a.effect.getTiming().delay,a.effect.getKeyframes()[0].translate];
    });
  });
  assert.deepEqual(gallery.map(([delay])=>delay),[0,50]);
  assert(gallery.every(([,move])=>move.includes('12px')));
  await page.waitForFunction(()=>!document.getAnimations().some(a=>a.id==='illustro-card-entry'));
  const filter=await page.evaluate(()=>{
    const $=s=>document.querySelector(s);
    const anim=(selector,id)=>$(selector).getAnimations().some(a=>a.id==='illustro-'+id);
    $('#ihScale').click();
    const scale=anim('.ih-work-card','card-move');
    $('#ihFilter').click();
    const expand=anim('#ihFilters','home-content');
    $('#ihOnlyFavorites').click();
    const empty=anim('#ihWorkNoResults','home-content');
    $('#ihClearFilters').click();
    return {scale,expand,empty,count:document.querySelectorAll('.ih-work-card').length};
  });
  assert.deepEqual(filter,{scale:true,expand:true,empty:true,count:2});
  for(const app of [false,true]){
    await page.emulateMedia({reducedMotion:app?'no-preference':'reduce'});
    await page.evaluate(app=>document.documentElement.toggleAttribute('data-illustro-reduced-motion',app),app);
    // The emulated OS change reaches MediaQueryList listeners on the next frame.
    await page.waitForFunction(app=>matchMedia('(prefers-reduced-motion: reduce)').matches===!app&&
      !document.querySelector('.ih-marker')&&!document.getAnimations().some(a=>a.id.startsWith('illustro-')),app);
    assert(await page.evaluate(()=>{
      for(const id of ['ihNavHome','ihFeatureNext','ihNavHelp','ihNavWorks','ihScale','ihNavHome'])document.getElementById(id).click();
      return !document.querySelector('.ih-marker')&&!document.getAnimations().some(a=>/^illustro-(underline|home-content|card-)/.test(a.id));
    }));
    assert.equal(await page.getAttribute('.tip-stage','data-playing'),'false');
  }
  // The app preference also interrupts an already running Tip, while an
  // explicit Play command remains available to people who prefer less motion.
  await page.evaluate(()=>document.documentElement.removeAttribute('data-illustro-reduced-motion'));
  await page.waitForSelector('.tip-stage[data-playing=true]');
  await page.evaluate(()=>document.documentElement.setAttribute('data-illustro-reduced-motion',''));
  await page.waitForSelector('.tip-stage[data-playing=false]');
  await page.click('#ihNavHelp');
  await page.click('.tip-controls [aria-label="再生"]');
  await page.waitForSelector('.tip-stage[data-playing=true]');
  assert.deepEqual(errors,[]);
  console.log('Card stagger, scale, filters, OS and app reduced motion OK');
}finally{await browser.close();}
