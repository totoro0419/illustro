import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.RT_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.R2_UI_URL || 'http://127.0.0.1:4173/';
const out = process.env.R2_UI_EVIDENCE || '/tmp/illustro-r2-ui';
const baseline = process.env.R2_UI_BASELINE === '1';
const namespace = process.env.R2_UI_NAMESPACE;
const expectedCommit = process.env.EXPECTED_COMMIT_SHA;
const macroName = '前の作品から使っているブラシを準備して、線画と塗りの位置を比べるための長い名前の操作セットを仕上げと見直しで使い分ける調整手順の記録';
const missingBrush = 'brush:imported-brush-no-longer-installed';
const browser = await chromium.launch({
  executablePath: process.env.R2_CHROMIUM,
  channel: process.env.R2_CHROMIUM ? undefined : 'chrome',
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
await mkdir(out, {recursive: true});
const all = [];
const viewports = [[1440,900], [1280,800], [800,1280], [390,844]];
for (const [width,height] of viewports) for (const colorScheme of ['light','dark']) {
  const key = width+'x'+height+'-'+colorScheme;
  if(process.env.R2_UI_ONLY&&!process.env.R2_UI_ONLY.split(',').includes(key))continue;
  const context = await browser.newContext({viewport:{width,height}, colorScheme, hasTouch: width < 900, locale:'ja-JP'});
  const page = await context.newPage();
  if(!baseline && width===390 && colorScheme==='light')await page.addInitScript(({namespace,macroName,missingBrush})=>{
    const key='illustro.macros.simple.v1';
    localStorage.setItem(namespace?namespace+':local:'+key:key,JSON.stringify({
      schema:'illustro.macros.simple',version:1,items:[{id:'fixture-missing-brush',name:macroName,steps:[missingBrush]}],
    }));
  },{namespace,macroName,missingBrush});
  if(!baseline)await page.addInitScript(()=>{
    Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:undefined});
  });
  if(namespace)await page.addInitScript(()=>{
    localStorage.setItem('ui-audit-unscoped-local','legacy');
    sessionStorage.setItem('ui-audit-unscoped-session','legacy');
  });
  page.setDefaultTimeout(9000);
  const row = {key, checks:{}, errors:[]};
  all.push(row);
  page.on('pageerror', error=>row.errors.push(String(error.stack??error)));
  const checkpoint = async (name, run) => {
    try {row.checks[name] = {pass:true, evidence:(await run()) ?? null};}
    catch (error) {
      row.checks[name] = {pass:false, error:String(error).slice(0,900)};
      console.error(key,name,String(error).split('\n')[0]);
      const modal=page.locator('dialog:modal');
      if(await modal.count()){
        const dismiss=modal.first().getByRole('button',{name:/^(閉じる|キャンセル)$/}).first();
        if(await dismiss.isVisible())await dismiss.click().catch(()=>{});
        else await page.keyboard.press('Escape');
      }
    }
    console.log(key,name,row.checks[name].pass?'pass':'fail');
  };
  const loc = selector=>page.locator(selector).first();
  const click = selector=>loc(selector).click();
  const choose = async (selector,value) => {
    const source=loc(selector);
    if(await source.isVisible())await source.selectOption(value);
    else{
      const trigger=source.locator('xpath=following-sibling::button[contains(@class,"workspace-choice")][1]');
      await trigger.click();
      const key=await trigger.getAttribute('aria-controls');
      const index=await source.evaluate((element,value)=>Array.from(element.options).findIndex(option=>option.value===value),value);
      assert(index>=0,'Missing option '+value);
      await page.locator('[id="'+key+'-'+index+'"]').click();
    }
    assert.equal(await source.inputValue(),value);
  };
  const box = selector=>loc(selector).boundingBox();
  const snap = item=>page.screenshot({path:out+'/'+key+'-'+item+'.png'});
  await checkpoint('create', async()=>{
    if(expectedCommit){
      const response=await page.request.get(new URL('release.json',base).href);
      assert(response.ok(),'release.json returned '+response.status());
      assert.equal((await response.json()).sourceCommit,expectedCommit);
    }
    await page.goto(base+'?backend=webgl2', {waitUntil:'domcontentloaded',timeout:30000});
    await click('#ihStart');
    const size = loc('#ihCanvasSetup');
    if (!(await size.evaluate(el=>el.open))) await click('#ihCanvasSetup > summary');
    await loc('#ihNewWidth').fill('512');
    await loc('#ihNewHeight').fill('384');
    const create = await box('#ihNewCreate'), cancel = await box('#ihNewCancel');
    const tap = async selector=>loc(selector).evaluate(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x+width/2,y+height/2));
    });
    if (!baseline) {
      assert(await tap('#ihNewCreate') && await tap('#ihNewCancel'));
      const hints=await loc('#ihPixelPreview').evaluate(el=>{
        const channels=color=>color.match(/[\d.]+/g).slice(0,3).map(Number);
        const luma=color=>channels(color).map(ch=>ch/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
        const fg=luma(getComputedStyle(el).color),bg=luma(getComputedStyle(el.closest('dialog')).backgroundColor);
        return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
      });
      assert(hints >= 4.5, 'size explanation contrast '+hints);
    }
    if (width===390) await snap('new');
    await click('#ihNewCreate');
    await page.waitForFunction(()=>!document.querySelector('#brush')?.disabled&&document.querySelector('#canvas')?.dataset.documentWidth==='512',undefined,{timeout:20000});
    if(expectedCommit)assert.equal(await loc('#canvas').getAttribute('data-commit'),expectedCommit);
    return {create,cancel,theme:await page.locator('html').evaluate(el=>el.getAttribute('data-illustro-theme')||getComputedStyle(el).colorScheme)};
  });
  if (!row.checks.create.pass) {
    await context.close();
    continue;
  }
  await checkpoint('panel-details', async()=>{
    const viewport=()=>loc('#canvas').evaluate(el=>({view:JSON.parse(el.dataset.view||'null'),zoom:document.querySelector('#zoomPercent').value}));
    const reveal = async()=>{
      if (!await loc('#brushPage').isVisible()) await click('#dockCompactToggle');
      if (await loc('#brushPage').getAttribute('aria-expanded')!=='true') await click('#brushPage');
    };
    await reveal();
    const initial = await box('#canvasArea');
    const before=await viewport();
    await click('.brush-detail-open');
    await loc('.workspace-details-pane:not([hidden])').waitFor();
    const canvas=await box('#canvasArea'), dock=await box('#rightDock');
    const aside=await loc('#workspace').isVisible(), splitter=await loc('#splitter').isVisible();
    if (!baseline) {
      assert(canvas.width >= (width<900 ? width*.75 : width*.5) - 1);
      assert(canvas.height >= height*(width<900 ? .45 : .55)-1);
      assert(canvas.x+canvas.width <= dock.x+1 || canvas.y+canvas.height <= dock.y+1);
      assert.equal(aside,width===1440);
      assert.equal(splitter,width>=1280);
    }
    if (colorScheme==='light'||width===390) await snap('brush-details');
    await click('.workspace-details-pane:not([hidden]) header button');
    if (!baseline) {
      const viewAfter=await viewport();
      assert.equal(viewAfter.zoom,before.zoom);
      assert.equal(viewAfter.view?.panX,before.view?.panX);
      assert.equal(viewAfter.view?.panY,before.view?.panY);
      assert(await loc('.brush-detail-open').isVisible());
    }
    return {initial,canvas,dock,aside,splitter,before,after:await viewport()};
  });
  await checkpoint('search', async()=>{
    await click('#allFeatures');
    await click('.c04-command-open');
    const result=loc('.c04-command-run strong');
    await result.waitFor();
    if(!baseline)await page.waitForFunction(()=>[...document.querySelectorAll('.c04-command-run strong')].every(el=>
      el.scrollHeight<=el.clientHeight+1||el.closest('.c04-command-result')?.querySelector('.c04-command-reveal:not([hidden])')));
    const items=await page.locator('.c04-command-run strong').evaluateAll(nodes=>nodes.map(el=>({
      text:el.textContent, horizontal:el.scrollWidth>el.clientWidth+1, vertical:el.scrollHeight>el.clientHeight+1
    })));
    if (!baseline) assert(items.every(item=>!item.horizontal));
    await page.keyboard.press('Escape');
    await loc('.c04-command-dialog').waitFor({state:'hidden'});
    return {count:items.length, horizontal:items.filter(item=>item.horizontal), vertical:items.filter(item=>item.vertical)};
  });
  await checkpoint('view-menu', async()=>{
    await click('#viewActionsOpen');
    await page.waitForFunction(baseline=>{
      const view=document.querySelector('#viewActions');
      return view?.matches(':popover-open')&&(baseline||!!view.style.top);
    },baseline);
    const menu=await box('#viewActions'), anchor=await box('#viewActionsOpen');
    if (!baseline) {
      assert(menu.x>=7 && menu.x+menu.width<=width-7);
      assert(Math.min(Math.abs(menu.y+menu.height-anchor.y),Math.abs(anchor.y+anchor.height-menu.y))<=8);
    }
    await click('#fitView');
    await page.keyboard.press('Escape');
    if (!baseline) assert(await loc('#viewActionsOpen').evaluate(el=>el===document.activeElement));
    return {anchor, menu};
  });
  await checkpoint('geometry', async()=>{
    if (!await loc('#workspacePanel').isVisible()) await click('#dockCompactToggle');
    await click('#workspacePanel');
    const toggle=loc('.box-toggle[aria-controls="documentBoxBody"]');
    if (await toggle.getAttribute('aria-expanded')==='false') await toggle.click();
    const modes=[['canvasResizeStart','resize-anchor'],['imageResizeStart','image-filter'],['cropStart','crop-coordinate']];
    for (const [id,active] of modes) {
      await click('#'+id);
      await loc('#geometryDialog').waitFor();
      if (!baseline) {
        const visible=await loc('#geometryDialog').evaluate((el,selected)=>[...el.querySelectorAll('.resize-anchor,.image-filter,.crop-coordinate')].every(field=>field.classList.contains(selected)===field.checkVisibility()),active);
        assert(visible, id+' exposes fields belonging to another mode');
      }
      await click('#geometryCancel');
    }
  });
  if(!baseline)await checkpoint('panel-list-and-hit-targets',async()=>{
    const panel=await loc('#rightDock').getAttribute('data-panel');
    await click('#allFeatures');
    await click('#workspaceToggle');
    assert.equal(await loc('#rightDock').getAttribute('data-panel'),panel);
    await click('#workspacePanelBack');
    await click('#featuresClose');
    assert.equal(await loc('#rightDock').getAttribute('data-panel'),panel);
    if(width<900){
      assert(!(await loc('#splitter').isVisible()));
      for(const id of ['paint','erase','smartFill','selection','transform','shapes','rulers']){
        const tool=loc('#'+id);
        await tool.scrollIntoViewIfNeeded();
        await tool.tap();
        const hit=await tool.evaluate(e=>{
          const {x,y,width,height}=e.getBoundingClientRect();
          return e.contains(document.elementFromPoint(x+width/2,y+height/2));
        });
        assert(hit,id+' is obstructed');
      }
    }else{
      const splitter=loc('#splitter');
      const old=await splitter.getAttribute('aria-valuenow');
      await splitter.focus();await page.keyboard.press('ArrowLeft');
      assert.notEqual(await splitter.getAttribute('aria-valuenow'),old);
      await page.keyboard.press('Home');
    }
    return {panel};
  });
  if(!baseline)await checkpoint('brush-width-and-opacity',async()=>{
    const size=loc('#sizeNumber'),opacity=loc('#brushOpacityNumber');
    for(const control of [size,opacity]){
      const usable=await control.evaluate(el=>{
        const {x,y,width,height}=el.getBoundingClientRect();
        return width>=24&&height>=24&&el.contains(document.elementFromPoint(x+width/2,y+height/2));
      });
      assert(usable,'Brush numeric input is obscured');
    }
    const initial=await opacity.inputValue();
    await opacity.fill('65');
    await opacity.press('Enter');
    assert.equal(await loc('#brushOpacity').inputValue(),'65');
    await opacity.fill(initial);
    await opacity.press('Enter');
  });
  if(!baseline)await checkpoint('shape-controls',async()=>{
    await click('#shapes');
    const region='[data-tool-panel="shapes"]';
    const type=region+' .shape-gradient-fields select';
    const fields=loc(region+' .shape-gradient-fields');
    const selects=fields.locator('select');
    for(const shape of ['rectangle','rounded','polygon','ellipse','polyline','bezier']){
      const selector=region+' select:has(option[value="rectangle"])';
      await choose(selector,shape);
      const selected=loc(selector);
      const picker=selected.locator('xpath=following-sibling::button[contains(@class,"workspace-choice")][1]');
      const bounds=await picker.boundingBox();
      assert(bounds?.width>=120,shape+' picker is too narrow');
    }
    await choose(type,'gradient');
    assert(!(await selects.nth(1).evaluate(el=>el.parentElement.getBoundingClientRect().width>0)));
    await choose(type,'shape');
    return {shapes:6};
  });
  if(!baseline && width===390 && colorScheme==='light')await checkpoint('long-command-and-missing-macro',async()=>{
    await click('#allFeatures');
    await click('#commandSearchOpen');
    await loc('#commandSearchDialog input').fill('前の作品から使っている');
    const needsReveal=await loc('.c04-command-run strong').evaluate(el=>el.scrollHeight>el.clientHeight+1);
    if(needsReveal)await loc('.c04-command-reveal:not([hidden])').tap();
    const full=await loc('.c04-command-run strong').evaluate(el=>({
      text:el.textContent,clip:el.scrollHeight>el.clientHeight+1,
    }));
    assert.equal(full.text,macroName);assert(!full.clip);
    await loc('#commandSearchDialog input').fill('操作セットを記録・再生');
    await page.getByRole('button',{name:/^操作セットを記録・再生/}).first().click();
    if(await loc('#allFeaturesPanel').isVisible())await click('#featuresClose');
    const macro=loc('.c04-simple-macros');
    await macro.locator('[role=combobox]').first().click();
    await page.getByRole('option',{name:/^前の作品から使っている/}).click();
    assert(await macro.getByRole('button',{name:'実行',exact:true}).isDisabled());
    assert((await macro.locator('.c04-macro-step label').innerText()).includes('見つからないブラシ'));
    await macro.getByText('使えない手順の詳細',{exact:true}).click();
    assert.equal(await macro.locator('code').innerText(),missingBrush);
    return {fullName:full.text,usedExpansion:needsReveal,diagnosticPreserved:true};
  });
  await checkpoint('drawing-and-undo', async()=>{
    await click('#paint');
    const canvas=loc('#canvas');
    const c=await box('#canvas'), area=await box('#canvasArea');
    const timings=[];
    for (let i=0;i<6;i++){
      const revision=await canvas.getAttribute('data-revision-id');
      const x=Math.max(c.x,area.x)+Math.min(c.width,area.width)*(.35+i*.025);
      const y=Math.max(c.y,area.y)+Math.min(c.height,area.height)*(.29+i*.04);
      const start=performance.now();
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+38,y+26,{steps:8});
      await page.mouse.up();
      await page.waitForFunction(old=>document.querySelector('#canvas')?.dataset.revisionId!==old,revision);
      timings.push(Math.round(performance.now()-start));
    }
    const current=await canvas.getAttribute('data-revision-id');
    await click('#undo');
    await page.waitForFunction(old=>document.querySelector('#canvas')?.dataset.revisionId!==old,current);
    return {samplesMs:timings};
  });
  if(!baseline && width===1280 && colorScheme==='light')await checkpoint('save-and-reopen',async()=>{
    const canvas=loc('#canvas');
    const original=await canvas.getAttribute('data-document-id'),revision=await canvas.getAttribute('data-revision-id');
    const download=page.waitForEvent('download',{timeout:25000});
    await click('#save');
    const downloaded=await download;
    const content=await readFile(await downloaded.path());
    assert(content.length>32);
    const reopened=await browser.newContext({viewport:{width,height},colorScheme,locale:'ja-JP'});
    try{
      const fresh=await reopened.newPage();
      await fresh.goto(base+'?backend=webgl2',{waitUntil:'domcontentloaded'});
      await fresh.locator('#ihSelectFile').waitFor();
      await fresh.locator('#openFile').setInputFiles({name:downloaded.suggestedFilename(),mimeType:'application/octet-stream',buffer:content});
      await fresh.waitForFunction(value=>document.querySelector('#canvas')?.dataset.documentId===value,original,{timeout:25000});
      assert.equal(await fresh.locator('#canvas').getAttribute('data-revision-id'),revision);
    }finally{await reopened.close();}
    return {bytes:content.length,revision};
  });
  if(namespace && width===1280 && colorScheme==='light')await checkpoint('storage-isolation',async()=>{
    await page.waitForFunction(async ns=>(await caches.keys()).some(name=>name.startsWith('illustro-preview-cache:'+ns+':')),namespace,{timeout:15000});
    const details=await page.evaluate(async ns=>{
      const databases=(await indexedDB.databases()).map(database=>database.name).filter(Boolean);
      const folders=[];
      for await(const [name] of await navigator.storage.getDirectory())folders.push(name);
      const registrations=(await navigator.serviceWorker.getRegistrations()).map(registration=>new URL(registration.scope).pathname);
      const cacheNames=await caches.keys();
      return {legacyLocal:localStorage.getItem('ui-audit-unscoped-local'),
        legacySession:sessionStorage.getItem('ui-audit-unscoped-session'),
        databases,folders,registrations,cacheNames,storageNamespace:ns};
    },namespace);
    assert.equal(details.legacyLocal,null);
    assert.equal(details.legacySession,null);
    assert(details.databases.some(name=>name.startsWith(namespace+'-')));
    assert(details.databases.every(name=>name.startsWith(namespace+'-')));
    assert(details.folders.includes(namespace));
    assert(details.folders.includes(namespace+'-tile-history'));
    assert(details.folders.every(name=>name===namespace||name.startsWith(namespace+'-')));
    assert(details.registrations.some(path=>path===new URL(base).pathname));
    assert(details.cacheNames.some(name=>name.startsWith('illustro-preview-cache:'+namespace+':')));
    return details;
  });
  await context.close();
}
await browser.close();
await writeFile(out+'/results.json', JSON.stringify(all,null,2)+'\n');
for (const row of all) console.log(row.key, Object.fromEntries(Object.entries(row.checks).map(([key,value])=>[key,value.pass ? 'pass' : value.error])),row.errors);
if (!baseline && all.some(row=>row.errors.length||Object.values(row.checks).some(test=>!test.pass))) process.exitCode=1;
