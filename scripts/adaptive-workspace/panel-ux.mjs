import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true,isMobile:true});
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const click=s=>page.locator(s).click();
  await page.goto(url.href);
  await click('#ihStart');await page.locator('[data-ih-preset="512x384"]').first().click();await click('#ihNewCreate');
  await page.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  const layers='#layerPageList',brushes='.brush-catalog';
  const waitSelected=(list,selector)=>page.waitForFunction(([list,selector])=>{
    const port=document.querySelector(list).getBoundingClientRect();
    const row=document.querySelector(list+' '+selector)?.getBoundingClientRect();
    return row?.height>0&&row.top>=port.top-.5&&row.bottom<=port.bottom+.5;
  },[list,selector]);
  const waitLayer=()=>waitSelected(layers,'.layer-row[aria-pressed=true]');
  const waitBrush=()=>waitSelected(brushes,'[data-brush-id][aria-pressed=true]');
  const toTop=selector=>page.locator(selector).evaluate(e=>{e.scrollTop=0;});
  if(!await page.isVisible(brushes))await click('#studioBrush');
  if(await page.isVisible('#quickBrushManage'))await click('#quickBrushManage');
  await click('.presetFilters [data-group=all]');
  const rows=page.locator(brushes+' [data-brush-id]');
  const picked=await rows.nth(18).evaluate(e=>{e.click();return e.dataset.brushId;});
  await waitBrush();
  assert.equal(await page.locator(brushes+' [aria-pressed=true][data-brush-id]').getAttribute('data-brush-id'),picked);
  console.log('Offscreen brush selection OK');
  await toTop(brushes);
  await click('#studioLayerTarget');
  const waitCount=n=>page.waitForFunction(n=>!document.querySelector('[data-layer-task]')&&document.querySelectorAll('#layerPageList .layer-row').length===n,n);
  const layerRows=page.locator(layers+' .layer-row');
  const before=await layerRows.count();
  for(let i=1;i<=11;i++){await click('#addLayerPage');await waitCount(before+i);}

  await toTop(layers);
  await layerRows.nth(10).evaluate(e=>e.click());
  await waitLayer();
  await toTop(layers);
  await click('[data-layer-command=duplicateLayer]');
  await waitCount(before+12);await waitLayer();
  await toTop(layers);
  await click('[data-layer-command=deleteLayer]');
  await waitCount(before+11);await waitLayer();
  await page.emulateMedia({reducedMotion:'reduce'});
  const grip=page.locator(layers+' .layer-grip').nth(4);
  const moved=await grip.evaluate(e=>e.closest('[data-layer-drop]').dataset.layerDrop);
  await grip.press('ArrowDown');
  await waitSelected(layers,'[data-layer-drop="'+moved+'"] .layer-grip');
  assert.equal(await page.locator(layers+' .layer-grip').nth(5).evaluate(e=>e.closest('[data-layer-drop]').dataset.layerDrop),moved);
  assert(await page.locator(layers+' .layer-grip:focus').count());
  console.log('Selection, duplicate, deletion and keyboard reorder OK');
  await click('#brushPage');
  await waitBrush();
  console.log('Reopened list OK');
  await page.emulateMedia({reducedMotion:'no-preference'});
  for(const [id,query,selector] of [['input','ペン・指','#studioInput > summary'],['accent','テーマ色','#uiAccentTitle'],['keySettings','ショートカット','.c04-shortcut-settings h3'],
    ['gesture','ジェスチャー','.c04-gesture-settings > summary'],['appearance','文字サイズ','#ihColorSettings > summary']]){
    await click('#commandSearchOpen');
    await page.fill('#commandSearchDialog input[type=search]',query);
    await click('#commandSearchDialog [data-flow-id="'+id+'"] .c04-command-run');
    await page.waitForFunction(s=>document.querySelector(s)===document.activeElement,selector);
    // Inspect the resting coordinates after the disclosure and any native
    // smooth scrolling, including an approach from below a sticky header.
    await page.waitForTimeout(620);
    await waitSelected('#boxStack',selector);
    await page.waitForFunction(s=>{
      const box=document.querySelector(s).getBoundingClientRect();
      const fixed=document.querySelector('#boxStack .workspace-box:not([hidden]) > .box-heading');
      return box.top>=fixed.getBoundingClientRect().bottom-1;
    },selector);
  }
  console.log('Search destinations and focus OK');
  await page.setViewportSize({width:1100,height:460});
  const switchTool=async (tool,expected)=>{
    await page.locator('#'+tool).evaluate(e=>e.click());
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    await page.waitForFunction(([tool,expected])=>document.querySelector('#documentBoxBody').dataset.activeToolPanel===tool&&
      document.querySelector('#boxStack').scrollTop===expected,[tool,expected]);
  };
  await switchTool('shapes',0);
  await page.waitForFunction(()=>{const e=document.querySelector('#boxStack');return e.scrollHeight>e.clientHeight+80;});
  await page.locator('#boxStack').evaluate(e=>new Promise(resolve=>{
    e.addEventListener('scroll',()=>resolve(),{once:true});e.scrollTo({top:80,behavior:'instant'});
  }));
  await page.waitForFunction(()=>document.querySelector('#boxStack').scrollTop===80);
  await switchTool('rulers',0);
  await switchTool('shapes',80);
  console.log('Separate tool scroll positions OK');
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
