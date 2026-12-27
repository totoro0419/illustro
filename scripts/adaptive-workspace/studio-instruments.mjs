// Supply the built adaptive preview URL. This creates a fresh, disposable profile.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const base=new URL(process.argv[2]);base.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--disable-gpu','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true,locale:'ja-JP',reducedMotion:process.env.ADAPTIVE_MOTION==='1'?'no-preference':'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const find=s=>page.locator(s),click=s=>find(s).click();
  await page.goto(base.href);
  await click('#ihStart');
  for(const dimension of ['Width','Height']){
    await click('#ihNew'+dimension);
    for(const digit of '480')await click('#studioNumberPad [data-key="'+digit+'"]');
    await click('#studioNumberPad [data-key=ok]');
  }
  await click('#ihNewCreate');
  await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  const width=selector=>find(selector).evaluate(e=>e.clientWidth);
  assert((await width('#rightDock'))<=300);
  assert((await width('#workspace'))>=290);
  await click('#morePages');
  await click('#pageIndex button:has-text("履歴")');
  assert.equal(await find('#rightDock').getAttribute('data-panel'),'historyBox');
  for(const [id,target] of [['brushPage','brushBox'],['workspaceLayers','layers'],['colorPage','colorBox']]){
    await click('#'+id);
    assert.equal(await find('#rightDock').getAttribute('data-panel'),target);
  }
  const paperHeight=await find('.surface').evaluate(e=>e.clientHeight);
  await click('#selection');
  await find('.drawing-controls #quickSelectAll').waitFor();
  assert.equal(await find('.surface').evaluate(e=>e.clientHeight),paperHeight);
  await click('#quickSelectAll');
  await find('#studioSelection [data-command=duplicateSelection]').waitFor();
  await click('#paint');
  await find('.canvas-top #studioSelection [data-command=clear]').waitFor();
  assert.equal(await find('#studioSelection button:visible').count(),1);
  assert.equal(await find('.surface').evaluate(e=>e.clientHeight),paperHeight);
  await click('#selection');
  await find('#studioSelection [data-command=duplicateSelection]').waitFor();
  await click('#studioSelection .selection-track button:last-child');
  await click('#selectionOther [data-command=undoSelection]');
  const redoSelection='#studioSelection [aria-label="選択をやり直す"]';
  await find(redoSelection).waitFor();
  await click('#paint');
  await find('#studioSelection').waitFor({state:'hidden'});
  await click('#selection');
  await click(redoSelection);
  await find('#studioSelection [data-command=duplicateSelection]').waitFor();
  await click('#studioSelection [data-command=clear]');
  await find('#size').waitFor();
  console.log('Dock shortcuts and selection without vertical reflow OK');

  for(const [width,height] of [[1280,800],[820,1180],[390,844],[844,390],[320,690]]){
    await page.setViewportSize({width,height});
    // A responsive layout may close the previous sheet during rotation.
    // Let that transition finish before deciding if it needs closing manually.
    await page.evaluate(async()=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      await Promise.allSettled(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished));
    });
    if(await page.isVisible('#rightDock.open #sheetClose'))await click('#sheetClose');
    for(const [row,slider,field] of [['.drawing-size','#size','#sizeNumber'],['.drawing-opacity','#brushOpacity','#brushOpacityNumber']]){
      const saved=await find(field).inputValue(),before=await find(slider).boundingBox();
      const position=Number(await find(slider).inputValue())/Number(await find(slider).getAttribute('max'));
      await find(slider).click({position:{x:before.width*(position<.5?.75:.3),y:before.height/2}});
      const next=await find(field).inputValue(),recall=find(row+' .drawing-recall');
      assert.notEqual(saved,next);
      assert.deepEqual(await find(slider).boundingBox(),before);
      assert.equal(await find(field).getAttribute('data-range-start'),saved);
      await recall.tap();
      assert.equal(await find(field).inputValue(),saved);
      await recall.tap();
      assert.equal(await find(field).inputValue(),next);
    }
    await click('#sizeNumber');
    const previous=await find('#sizeNumber').getAttribute('data-range-start');
    assert.equal(await find('#studioNumberPad [data-key=start]').textContent(),'開始時 '+previous+'px');
    await click('#studioNumberPad [data-key=cancel]');
    console.log('Stable size, opacity and recall OK',width,height);
  }
  await page.setViewportSize({width:390,height:844});
  await click('#studioBrush');
  if(await page.isVisible('#quickBrushManage'))await click('#quickBrushManage');
  await find('.presetStar').nth(1).tap();
  assert(await page.isVisible('#rightDock.open'));
  const row=find('.brush-catalog [data-brush-id=foundation-round-pen]');
  await row.tap();
  await page.waitForSelector('#rightDock.open',{state:'hidden'});
  assert.equal(await find('#canvas').getAttribute('data-selected-preset-id'),'foundation-round-pen');
  assert.equal(await find('.drawing-recall:visible').count(),0);
  const before=await find('#canvas').getAttribute('data-revision-id');
  await page.mouse.move(180,350);await page.mouse.down();await page.mouse.move(222,410,{steps:6});await page.mouse.up();
  await page.waitForFunction(before=>document.querySelector('#canvas').dataset.revisionId!==before,before);
  await click('#studioBrush');
  if(await page.isVisible('#quickBrushManage'))await click('#quickBrushManage');
  await row.tap();
  await page.waitForSelector('#rightDock.with-workspace-details');
  assert.deepEqual(errors,[]);
  console.log('Phone favorite, brush change, first stroke and edit active brush OK');
}finally{await browser.close();}
