import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';

const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH||'playwright');
const base=process.env.R2_UI_URL||'http://127.0.0.1:4173/';
const out=process.env.R2_UI_EVIDENCE||'/tmp/illustro-ui-editing';
const browser=await chromium.launch({
  executablePath:process.env.R2_CHROMIUM,
  channel:process.env.R2_CHROMIUM?undefined:'chrome',
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
const page=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP'});
page.setDefaultTimeout(7500);
const outcomes={};
const by=selector=>page.locator(selector).first();
const click=selector=>by(selector).click();
const current=()=>by('#canvas').getAttribute('data-revision-id');
const textButton=(region,text)=>page.locator(region).getByRole('button',{name:text,exact:true});
const changed=old=>page.waitForFunction(id=>document.querySelector('#canvas')?.dataset.revisionId!==id,old);
const idle=()=>page.waitForFunction(()=>document.querySelector('#canvas')?.dataset.historyBusy==='false');
const select=async(element,index)=>{
  if(await element.isVisible()){await element.selectOption({index});return;}
  const button=element.locator('xpath=following-sibling::button[contains(@class,"workspace-choice")][1]');
  await button.click();
  await click('[id="'+await button.getAttribute('aria-controls')+'-'+index+'"]');
};
const snapshots=filename=>page.screenshot({path:out+'/'+filename+'.png'});
async function exercise(id,operation){
  if(process.env.R2_UI_EDIT_ONLY&&!id.split('/').includes(process.env.R2_UI_EDIT_ONLY))return;
  try{outcomes[id]={pass:true,evidence:await operation()??null};}
  catch(error){
    outcomes[id]={pass:false,error:String(error).slice(0,1300)};
    for(const dialog of await page.locator('dialog[open]').all()){
      if(await dialog.isVisible())await dialog.press('Escape').catch(()=>{});
    }
  }
  console.log(id,outcomes[id]);
}
async function documentTools(){
  await click('#workspacePanel');
  const button=by('.box-toggle[aria-controls="documentBoxBody"]');
  if(await button.getAttribute('aria-expanded')==='false')await button.click();
}

await mkdir(out,{recursive:true});
await page.goto(base+'?backend=webgl2',{waitUntil:'domcontentloaded'});
await click('#ihStart');await click('#ihNewCreate');
await page.waitForFunction(()=>document.querySelector('#canvas')?.dataset.documentWidth==='512');
await idle();
await click('#paint');
await click('#viewActionsOpen');await click('#fitView');await page.keyboard.press('Escape');
const at=await by('#canvas').boundingBox(),area=await by('#canvasArea').boundingBox();
const x=Math.max(at.x,area.x)+Math.min(at.width,area.width)*.35;
const y=Math.max(at.y,area.y)+Math.min(at.height,area.height)*.39;
const initial=await current();
await page.mouse.move(x,y);
await page.mouse.down();
await page.mouse.move(x+38,y+26,{steps:8});
await page.mouse.up();
await changed(initial);
await idle();

await exercise('UI-041',async()=>{
  const tests=[['canvasResizeStart','540'],['imageResizeStart','550'],['cropStart','500']];
  const start=await current();
  for(const [id,width] of tests){
    await documentTools();await click('#'+id);await by('#geometryWidth').fill(width);
    await click('#geometryApply');
    await by('#geometryDialog').waitFor({state:'hidden'});
    await page.waitForFunction(width=>document.querySelector('#canvas')?.dataset.documentWidth===width&&!document.querySelector('#geometryApply')?.disabled,width);
    await click('#undo');
    try{
      await page.waitForFunction(()=>document.querySelector('#canvas')?.dataset.documentWidth==='512');
      await idle();
    }catch(error){
      throw Error(id+' · '+await by('#status').innerText()+' · '+String(error));
    }
  }
  assert.equal(await current(),start);
  return {appliedAndUndone:tests.map(([id])=>id)};
});

await exercise('UI-034/UI-045',async()=>{
  await click('#workspaceHistory');
  const dialog=page.getByRole('dialog',{name:'作品の履歴'});
  await dialog.waitFor();
  await select(dialog.locator('label').filter({hasText:'比較する時点'}).locator('select'),1);
  await dialog.getByRole('button',{name:'現在と比較',exact:true}).click();
  await dialog.locator('.artwork-history-previews figure').nth(1).waitFor();
  const figures=dialog.locator('.artwork-history-previews figure');
  assert.equal((await figures.nth(0).boundingBox()).width,(await figures.nth(1).boundingBox()).width);
  const matrix=await figures.nth(1).locator('img').evaluate(img=>img.style.transform);
  await figures.nth(0).getByRole('button',{name:'拡大',exact:true}).click();
  assert.notEqual(await figures.nth(1).locator('img').evaluate(img=>img.style.transform),matrix);
  await snapshots('history-comparison');
  await dialog.getByRole('button',{name:'閉じる',exact:true}).click();
});

await exercise('UI-043/UI-048',async()=>{
  await documentTools();
  const clipboard='details:has(> summary:text-is("コピー・切り取り・貼り付け"))';
  await click(clipboard+' > summary');
  const before=await current();
  await click('#c06CopyLayer');
  await click('#c06PastePreview');
  await textButton('.c06-placement-toolbar','取り消す').click();
  assert.equal(await current(),before);
  await click('#c06PastePreview');
  await textButton('.c06-placement-toolbar','この位置に確定').click();
  await changed(before);
  await idle();
  assert.equal(await page.locator('dialog:modal').count(),0);
  await click('#undo');await idle();
  assert.equal(await current(),before);
  return {cancelled:true,confirmedInOneStep:true,undone:true};
});

await exercise('UI-021/UI-026/UI-040',async()=>{
  await click('#allFeatures');
  await click('[data-category="reference-assets"]');
  await textButton('#featuresItems','素材庫').click();
  const labels=await page.locator('#assetsBoxBody label').evaluateAll(nodes=>nodes
    .filter(el=>el.checkVisibility()).map(el=>el.firstChild?.textContent?.trim()));
  assert(labels.includes('絞り込み')&&labels.includes('追加する素材の種類'));
  await click('#allFeatures');
  await click('[data-category="guides-rulers"]');
  await by('[data-tool-panel="rulers"]').waitFor();
  assert(!(await by('#featuresActions').isVisible()));
});

await exercise('UI-027/UI-033',async()=>{
  await click('#layer');
  await click('#layerSettingsTrigger');
  await click('#layerComps > summary');
  assert(await by('#layerActionsMenu .layer-detail-back').isVisible());
  assert(!(await by('#layerVectorMask').isVisible()));
  await click('.layer-detail-back');
  await click('#layerVectorMask > summary');
  assert(!(await by('#layerComps').isVisible()));
  await page.keyboard.press('Escape');await page.keyboard.press('Escape');
  const head=await current();
  await click('#layerBlendMode');
  const dialog=page.getByRole('dialog',{name:'レイヤーの合成モード'});
  await dialog.waitFor();
  assert(await by('#layerPageList').isVisible());
  await select(dialog.locator('select').first(),3);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await current(),head);
});

await exercise('UI-031/UI-032',async()=>{
  if(await by('#colorPage').getAttribute('aria-expanded')!=='true')await click('#colorPage');
  const ring=by('#colorOrbitPicker'),hint=by('#colorOrbitHint');
  await ring.waitFor();await hint.waitFor();
  const ringBox=await ring.boundingBox(),hintBox=await hint.boundingBox();
  assert(ringBox.y+ringBox.height<=hintBox.y+1);
  const wheel=by('#colorOrbitWheel');
  await wheel.focus();
  const hue=await wheel.getAttribute('aria-valuenow');
  await wheel.press('ArrowRight');
  assert.notEqual(await wheel.getAttribute('aria-valuenow'),hue);
  return {explanationBelowRing:true,keyboardHueChanged:true};
});

await exercise('UI-036',async()=>{
  if(await by('#brushPage').getAttribute('aria-expanded')!=='true')await click('#brushPage');
  const head=await current();
  await textButton('#brushBoxBody','このブラシを試し描き').click();
  const trial=by('.workspace-details-pane:not([hidden]) #sharedBrushTestPad canvas');
  await trial.waitFor();await trial.scrollIntoViewIfNeeded();
  const bounds=await trial.boundingBox();
  await page.mouse.move(bounds.x+bounds.width*.3,bounds.y+bounds.height*.47);
  await page.mouse.down();
  await page.mouse.move(bounds.x+bounds.width*.56,bounds.y+bounds.height*.55,{steps:9});
  await page.mouse.up();
  assert.equal(await current(),head);
  await click('.workspace-details-pane:not([hidden]) header button');
  assert.equal(await by('#rightDock').getAttribute('data-panel'),'brushBox');
});

await exercise('UI-042',async()=>{
  if(await by('#brushPage').getAttribute('aria-expanded')!=='true')await click('#brushPage');
  await click('[aria-controls="brushBoxMoreMenu"]');
  await click('#brushBoxMoreMenu .c04-float-menu');
  const floating=by('.c04-panel-float[data-box-id="right.brush"]');
  await floating.waitFor();
  const rect=await floating.boundingBox(),undo=await by('#undo').boundingBox();
  assert(rect.y+rect.height<undo.y);
  await floating.getByRole('button',{name:'元の位置へ',exact:true}).click();
  await floating.waitFor({state:'hidden'});
  assert(await by('#boxStack [data-box-id="right.brush"]').isVisible());
});

await browser.close();
await writeFile(out+'/editing.json',JSON.stringify(outcomes,null,2)+'\n');
if(Object.values(outcomes).some(result=>!result.pass))process.exitCode=1;
