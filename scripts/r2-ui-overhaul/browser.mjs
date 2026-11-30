import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.RT_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.R2_UI_URL || 'http://127.0.0.1:4173/';
const out = process.env.R2_UI_EVIDENCE || '/tmp/illustro-r2-ui';
const baseline = process.env.R2_UI_BASELINE === '1';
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
  const context = await browser.newContext({viewport:{width,height}, colorScheme, hasTouch: width < 900, locale:'ja-JP'});
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const row = {key, checks:{}, errors:[]};
  all.push(row);
  page.on('pageerror', error=>row.errors.push(String(error.stack??error)));
  const checkpoint = async (name, run) => {
    try {row.checks[name] = {pass:true, evidence:(await run()) ?? null};}
    catch (error) {row.checks[name] = {pass:false, error:String(error).slice(0,900)};}
  };
  const loc = selector=>page.locator(selector).first();
  const click = selector=>loc(selector).click();
  const box = selector=>loc(selector).boundingBox();
  const snap = item=>page.screenshot({path:out+'/'+key+'-'+item+'.png'});
  await checkpoint('create', async()=>{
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
    return {create,cancel,theme:await page.locator('html').evaluate(el=>el.getAttribute('data-illustro-theme')||getComputedStyle(el).colorScheme)};
  });
  if (!row.checks.create.pass) {
    await context.close();
    continue;
  }
  await checkpoint('panel-details', async()=>{
    const viewport=()=>loc('#canvas').evaluate(el=>({scale:el.parentElement.style.transform,zoom:document.querySelector('#zoomPercent').value}));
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
    if (colorScheme==='light') await snap('brush-details');
    await click('.workspace-details-pane:not([hidden]) header button');
    if (!baseline) {
      assert.equal((await viewport()).zoom,before.zoom);
      assert(await loc('.brush-detail-open').isVisible());
    }
    return {initial,canvas,dock,aside,splitter,before,after:await viewport()};
  });
  await checkpoint('search', async()=>{
    await click('#allFeatures');
    await click('.c04-command-open');
    const result=loc('.c04-command-run strong');
    await result.waitFor();
    const items=await page.locator('.c04-command-run strong').evaluateAll(nodes=>nodes.map(el=>({
      text:el.textContent, horizontal:el.scrollWidth>el.clientWidth+1, vertical:el.scrollHeight>el.clientHeight+1
    })));
    if (!baseline) assert(items.every(item=>!item.vertical));
    await page.keyboard.press('Escape');
    await loc('.c04-command-dialog').waitFor({state:'hidden'});
    return {count:items.length, horizontal:items.filter(item=>item.horizontal), vertical:items.filter(item=>item.vertical)};
  });
  await checkpoint('view-menu', async()=>{
    await click('#viewActionsOpen');
    await page.waitForFunction(()=>document.querySelector('#viewActions')?.matches(':popover-open'));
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
  await context.close();
}
await browser.close();
await writeFile(out+'/results.json', JSON.stringify(all,null,2)+'\n');
for (const row of all) console.log(row.key, Object.fromEntries(Object.entries(row.checks).map(([key,value])=>[key,value.pass ? 'pass' : value.error])),row.errors);
if (!baseline && all.some(row=>row.errors.length||Object.values(row.checks).some(test=>!test.pass))) process.exitCode=1;
