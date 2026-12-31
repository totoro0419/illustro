// Exercise the production number editor, unavailable controls and export scopes.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  const at=s=>page.locator(s).first(),click=s=>at(s).click();
  await page.addInitScript(()=>{
    const animate=Element.prototype.animate;
    window.signals=[];
    Element.prototype.animate=function(frames,options){
      const result=animate.call(this,frames,options);
      if(result.id.startsWith('illustro-'))window.signals.push(result.id.slice(9));
      return result;
    };
  });
  const take=()=>page.evaluate(()=>window.signals.splice(0));
  const expect=async name=>{
    const events=await take();
    assert(events.includes(name),name+' missing from '+events);
  };
  await page.goto(process.argv[2]+'#home');
  await click('#ihStart');await click('#ihAdvanced summary');
  await click('#ihNewEmptyLayers');await expect('check');
  await click('#ihNewEmptyLayers');await expect('uncheck');
  const choice='#ihNewDialog .workspace-choice:not([hidden])';
  await click(choice);
  await page.waitForFunction(s=>getComputedStyle(document.querySelector(s+' > .ui-icon')).rotate==='180deg',choice);
  await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
  await expect('choice-value');
  await page.waitForFunction(s=>getComputedStyle(document.querySelector(s+' > .ui-icon')).rotate==='none',choice);
  await click(choice);await page.keyboard.press('Home');await page.keyboard.press('Enter');
  await click('[data-ih-preset="512x384"]');await click('#ihNewCreate');
  await page.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  const redo=at('#redo');
  assert(await redo.isDisabled());
  const r=await redo.boundingBox();
  await page.mouse.click(r.x+r.width/2,r.y+r.height/2);
  await page.waitForSelector('#feedbackLine[data-kind=reason]:visible,#feedbackCompact[data-kind=reason]:visible');
  await expect('unavailable');assert(await redo.isDisabled());
  console.log('Choice confirmation, check/uncheck and disabled command OK');
  await click('#sizeNumber');
  await click('#studioNumberPad [data-key=clear]');
  await click('#studioNumberPad [data-key="0"]');
  assert(await at('#studioNumberPad [data-key=ok]').isDisabled());
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#studioNumberPad').matches(':popover-open'));
  await click('#sizeNumber');
  const value=at('.studio-number-display');
  const start=await value.innerText();
  await click('#studioNumberPad [data-key=plus]');
  await expect('number-edit');assert.notEqual(await value.innerText(),start);
  await click('#studioNumberPad [data-key=start]');
  assert.equal(await value.innerText(),start);
  // Pause at a deterministic instant to catch a missing visual change.
  const sample=await page.evaluate(()=>{
    const display=document.querySelector('.studio-number-display');
    document.querySelector('#studioNumberPad [data-key=plus]').click();
    const a=display.getAnimations().find(a=>a.id==='illustro-number-edit');
    a.pause();a.currentTime=24;
    const opacity=+getComputedStyle(display).opacity;
    a.finish();return opacity;
  });
  assert(sample>.56&&sample<1);
  await click('#studioNumberPad [data-key=ok]');await expect('number-commit');
  const slider=at('#size'),box=await slider.boundingBox();
  const begin=await slider.inputValue();
  await page.mouse.move(box.x+box.width*.2,box.y+box.height/2);await page.mouse.down();
  await take();await page.mouse.move(box.x+box.width*.55,box.y+box.height/2,{steps:6});
  assert(!(await take()).includes('range-value'));assert.notEqual(await slider.inputValue(),begin);
  await page.mouse.up();await expect('range-value');
  console.log('Number entry, reset, commit and uninterrupted range drag OK');
  // Inject announcements only. This exercises the existing status routing,
  // never a real file operation or a fabricated persisted document.
  await page.evaluate(()=>{document.querySelector('#status').textContent='画像を書き出しています。描画は続けられます。';});
  await page.waitForFunction(()=>!!document.querySelector(':is(#feedbackLine,#feedbackCompact)[data-kind=pending]:not([hidden])'));
  const replacement=await page.evaluate(async()=>{
    const status=document.querySelector('#status');
    const read=()=>document.querySelector(':is(#feedbackLine,#feedbackCompact):not([hidden])')?.dataset.kind;
    const ink=document.getAnimations().some(a=>a.animationName==='illustro-working');
    status.textContent='書き出しに失敗しました。';await Promise.resolve();
    const failure=read();
    status.textContent='クリップボードにコピーしました。';await Promise.resolve();
    const result=read();
    status.textContent='線を描きました。';await Promise.resolve();
    return {ink,failure,result,quiet:!read()};
  });
  assert.deepEqual(replacement,{ink:true,failure:'important',result:'result',quiet:true});
  await expect('notice-change');
  await page.evaluate(()=>document.querySelector('#exportImage').click());
  await click('#exportKinds [data-format=jpeg]');await expect('format-caption');
  assert(await at('#exportQualityRow').isVisible());
  const scope='#exportScopeChoices';
  await page.waitForFunction(()=>!document.querySelector('#exportDialog').getAnimations().length);
  const travel=await page.evaluate(s=>{
    const row=document.querySelector(s),get=v=>row.querySelector('button[value='+v+']');
    const x=e=>e.getBoundingClientRect().left;
    get('active').click();
    const mark=row.querySelector('.export-scope-mark');
    const flight=mark.getAnimations()[0];flight.pause();flight.currentTime=45;
    const next=x(mark),a=x(get('artwork')),b=x(get('active'));
    get('artwork').click();
    return {a,b,next,jump:Math.abs(x(row.querySelector('.export-scope-mark'))-next)};
  },scope);
  assert(travel.next>travel.a&&travel.next<travel.b&&travel.jump<1,JSON.stringify(travel));
  await expect('scope-thumbnail');
  await page.setViewportSize({width:390,height:800});
  await click('#exportDetails > summary');
  await click('#exportPixelScale');
  await click('#studioNumberPad [data-key=minus]');await expect('number-limit');
  await click('#studioNumberPad [data-key=plus]');
  await click('#studioNumberPad [data-key=ok]');
  await expect('dimensions');
  assert.match(await at('#exportDetails summary span').innerText(),/1024/);
  await page.emulateMedia({reducedMotion:'reduce'});
  await take();await click(scope+' [value=active]');
  assert(!(await take()).includes('scope-thumbnail'));
  assert.equal(await at(scope+' [value=active]').getAttribute('aria-pressed'),'true');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>document.documentElement.toggleAttribute('data-illustro-reduced-motion',true));
  await click(scope+' [value=artwork]');assert(!(await take()).includes('scope-thumbnail'));
  await click('#exportCancel');
  assert.deepEqual(errors,[]);
  console.log('Export travel, mid-flight reversal, phone dimensions and both motion preferences OK',travel);
}finally{await browser.close();}
