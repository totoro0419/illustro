// Fresh context only. Interact through the visible UI, read pixels via the existing performance probe.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const [base,out='test-results/adaptive',reference]=process.argv.slice(2);
assert(out!==reference);
mkdirSync(out,{recursive:true});
const url=new URL(base);
url.search='?perf=1';url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--disable-gpu','--disable-dev-shm-usage']});
const timings={},errors=[],visual={};
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'});
  page.on('pageerror',e=>errors.push(e.name));
  const click=s=>page.locator(s).click();
  const canvas=page.locator('#canvas');
  const attr=k=>canvas.getAttribute('data-'+k);
  const ready=()=>page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  const idle=previous=>page.waitForFunction(id=>{
    const c=document.querySelector('#canvas').dataset;
    return c.revisionId!==id&&c.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy();
  },previous);
  const measure=async(name,fn)=>{
    const t=performance.now();await fn();timings[name]=Math.round(performance.now()-t);
  };
  async function screen(name,selectors){
    await page.evaluate(()=>document.fonts.ready);
    for(const s of selectors){
      const el=page.locator(s);
      await el.waitFor({state:'visible'});
      assert(await el.evaluate(e=>{
        const r=e.getBoundingClientRect();
        return r.width>=20&&r.height>=20&&r.left>=-2&&r.top>=-2&&r.right<=innerWidth+2&&r.bottom<=innerHeight+2&&
          e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }),name+' clipped, covered or undersized '+s);
    }
    const png=await page.screenshot({path:out+'/'+name+'.png',animations:'disabled',caret:'hide'});
    if(reference){
      const before=readFileSync(reference+'/'+name+'.png');
      // Count pixels with a visible channel difference, ignoring slight rasterization noise.
      const diff=await page.evaluate(async pair=>{
        const [a,b]=await Promise.all(pair.map(async str=>{
          const img=new Image();img.src='data:image/png;base64,'+str;await img.decode();
          const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
          const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
          return ctx.getImageData(0,0,c.width,c.height);
        }));
        if(a.width!==b.width||a.height!==b.height)return {ratio:1};
        let n=0,left=a.width,right=0,top=a.height,bottom=0;
        for(let i=0;i<a.data.length;i+=4)for(let k=i;k<i+4;k++){
          if(Math.abs(a.data[k]-b.data[k])>16){
            n++;
            const x=(i/4)%a.width,y=Math.floor(i/4/a.width);
            left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
            break;
          }
        }
        return {ratio:n/(a.width*a.height),n,left,top,right,bottom};
      },[before,png].map(v=>v.toString('base64')));
      // Even a whole control can move without reaching 0.5% of a desktop viewport.
      if(diff.ratio)console.warn('Review changed region',name,diff);
      visual[name]=diff.ratio;
    }
  }
  async function create(size='480'){
    await click('#ihStart');
    for(const k of ['Width','Height'])await page.locator('#ihNew'+k).evaluate((e,size)=>{
      e.value=size;e.dispatchEvent(new Event('input',{bubbles:true}));
    },size);
    await click('#ihTransparent');
    await measure('create',async()=>{await click('#ihNewCreate');await ready();});
    assert.equal(await attr('document-width'),size);
  }
  async function drag(x,y,dx,dy){
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:5});await page.mouse.up();
  }
  const pixels=()=>page.evaluate(async()=>{
    const {renderer,controller}=window.__illustroPerformance.probe();
    const data=await renderer.read(controller.selectedLayer.surface.descriptor.surfaceId);
    let painted=0,hash=0;
    for(let i=0;i<data.length;i++){
      if(i%4===3&&data[i])painted++;
      hash=(Math.imul(hash,31)+data[i])>>>0;
    }
    return {painted,hash};
  });
  const edit=async fn=>{const prev=await attr('revision-id');await fn();await idle(prev);};
  await measure('home',async()=>{await page.goto(url.href);await page.waitForSelector('#ihStart');});
  await screen('home',['#ihStart']);
  await create();
  const documentId=await attr('document-id');
  await screen('editor',['#home','#undo','#redo','#paint','#selection']);
  const box=await canvas.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  await measure('stroke',()=>edit(()=>drag(x-50,y,100,0)));
  const ink=await pixels();assert(ink.painted>0);
  await measure('undo',()=>edit(()=>click('#undo')));
  assert.equal((await pixels()).painted,0);
  await measure('redo',()=>edit(()=>click('#redo')));
  assert.deepEqual(await pixels(),ink);
  await screen('ink',['#undo']);
  console.log('Ink and history OK',ink);
  await click('#selection');await drag(x-90,y-65,180,130);
  const clear='[aria-label="選択を解除"]:visible';
  await screen('selection',[clear,'[data-command=transform]:visible']);
  await click('[data-command=transform]:visible');
  await page.waitForSelector('[data-edit-panel=transform] .transform-active-only:visible');
  await edit(()=>drag(x,y,0,36));
  await click(clear);
  await click('#paint');
  assert.notDeepEqual(await pixels(),ink);
  await edit(()=>drag(x-50,y-115,100,0));
  const drawing=await pixels();assert(drawing.painted>ink.painted);
  console.log('Selection OK');
  await click('#smartFill');
  await measure('fill',()=>edit(()=>page.mouse.click(x+120,y+130)));
  assert((await pixels()).painted>drawing.painted);
  await edit(()=>click('#undo'));assert.deepEqual(await pixels(),drawing);
  await click('#paint');
  await click('#studioBrush');
  if(await page.isVisible('#quickBrushManage'))await click('#quickBrushManage');
  await screen('brush',['.brush-detail-open']);
  await click('[data-brush-id=foundation-round-pen]:visible');
  await click('#studioLayerTarget');
  await screen('layers',['#addLayerPage']);
  const layer=await attr('selected-layer-id');
  await edit(()=>click('#addLayerPage'));
  assert.notEqual(await attr('selected-layer-id'),layer);
  assert.equal((await pixels()).painted,0);
  await edit(()=>drag(x-30,y,60,20));
  const last=await pixels();assert(last.painted>0);
  assert.equal(await attr('selected-preset-id'),'foundation-round-pen');
  await page.waitForSelector('#saveState[data-autosave-pending=false]',{state:'attached'});
  await click('#home');await page.waitForSelector('#ihContinue');
  await page.reload();await click('#ihContinue');await ready();await idle(null);
  assert.equal(await attr('document-id'),documentId);
  assert.deepEqual(await pixels(),last);
  assert.equal(await attr('selected-preset-id'),'foundation-round-pen');
  for(const [width,height] of [[1024,768],[390,844],[844,390]]){
    await page.setViewportSize({width,height});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    if(await page.isVisible('#rightDock.open #sheetClose'))await click('#sheetClose');
    await screen('editor-'+width,width===1024?['#undo','#redo','#home']:['#home','#studioColor']);
  }
  await page.setViewportSize({width:1280,height:800});
  await click('#home');await page.waitForSelector('#ihStart');
  const firstCreate=timings.create;
  await create();
  timings.switch=timings.create;timings.create=firstCreate;
  assert.notEqual(await attr('document-id'),documentId);
  assert.equal((await pixels()).painted,0);
  assert.equal(await attr('can-undo'),'false');
  assert.equal(await attr('layer-count'),'1');
  if(process.env.ADAPTIVE_EXTENDED==='1'){
    await edit(()=>drag(x-50,y,100,0));
    await click('#selection');await drag(x-90,y-65,180,130);
    await edit(()=>click('[data-command=duplicateSelection]:visible'));
    await page.waitForSelector('[data-edit-panel=transform] .transform-active-only:visible');
    assert.equal(await attr('layer-count'),'2');
    const copy=await pixels();assert(copy.painted>0);
    await edit(()=>drag(x,y,0,36));
    assert.notDeepEqual(await pixels(),copy);
    await edit(()=>click('#undo'));assert.deepEqual(await pixels(),copy);
    await click(clear);
    // Re-enter the same tool on the same document after undoing a copied selection.
    await click('#paint');await click('#selection');await drag(x-90,y-65,180,130);
    await click('[data-command=transform]:visible');
    await page.waitForSelector('[data-edit-panel=transform] .transform-active-only:visible');
    await edit(()=>drag(x,y,24,0));assert.notDeepEqual(await pixels(),copy);
    await click(clear);await click('#paint');
    await edit(()=>click('#undo'));assert.deepEqual(await pixels(),copy);
    await click('#workspaceHistory');await click('#openArtworkHistory');
    await page.waitForSelector('.artwork-history-panel:visible');
    await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    await page.context().setOffline(true);
    const offline=new URL(base);offline.search='?diagnostics=1';offline.hash='home';
    await page.goto(offline.href);await click('#ihContinue');await ready();
    const report=await page.evaluate(()=>JSON.parse(window.__illustroDiagnostics.report()));
    assert(!report.unavailable&&report.history.revisions>0&&report.saving.failed===false);
    assert.match(report.build,/^[a-f0-9]{40}$/);
    assert.equal(await page.evaluate(()=>!!window.__illustroPerformance),false);
    console.log('Duplicate, transform, undo, history panel and offline restore OK',report.backend);
  }
  if(process.env.ADAPTIVE_EDITING==='1'){
    const {exerciseEditing}=await import('./editing.mjs');
    await page.context().setOffline(false);
    await page.goto('about:blank');
    await page.goto(url.href);
    const first=timings.create;
    // 320 square exercises the small-target branch of the tiled stroke preview.
    await create('320');timings.create=first;
    const area=await canvas.boundingBox();
    await exerciseEditing({page,click,attr,edit,drag,pixels,x:area.x+area.width/2,y:area.y+area.height/2});
  }
  assert.deepEqual(errors,[]);
  writeFileSync(out+'/times.json',JSON.stringify(timings,null,2));
  if(reference){
    const prior=JSON.parse(readFileSync(reference+'/times.json'));
    for(const [k,v] of Object.entries(timings))if(v>prior[k]*2&&v-prior[k]>150)console.warn('Timing warning',k,prior[k],v);
  }
  console.log({timings,visual});
  for(const [name,ratio] of Object.entries(visual))assert(ratio<0.005,'Review '+name+' vs reference');
}finally{await browser.close();}
