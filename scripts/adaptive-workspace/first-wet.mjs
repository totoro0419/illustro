// Hold GPU readiness. Allow settings, reject a held pointer, then exercise actual wet ink and history.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);
url.search='?perf=1';url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1200,height:816}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.drawingWorkers=0;
    window.Worker=class extends Worker{
      constructor(src,options){
        super(src,options);
        if(!String(src).includes('drawing.worker'))return;
        window.drawingWorkers++;
        const send=this.postMessage.bind(this);
        this.postMessage=(m,...args)=>{
          if(m.method==='readyForInk'){
            window.resumeInk=()=>send(m,...args);
            return;
          }
          send(m,...args);
        };
      }
    };
  });
  await page.goto(url.href);
  const click=id=>page.locator('#'+id).evaluate(el=>el.click());
  if(process.env.HOME_MS)await page.waitForTimeout(Number(process.env.HOME_MS));
  await click('ihStart');await click('ihTransparent');await click('ihNewCreate');
  await page.waitForFunction(()=>window.resumeInk&&!document.querySelector('#app').inert);
  assert.equal(await page.evaluate(()=>window.drawingWorkers),1);
  const canvas=page.locator('#canvas'),box=await canvas.boundingBox();
  const before=await canvas.getAttribute('data-revision-id');
  await page.evaluate(()=>{
    for(const [id,value] of [['brushGroup','all'],['brush','wet-01'],['sizeNumber','120']]){
      const el=document.getElementById(id);el.value=value;
      el.dispatchEvent(new Event('input',{bubbles:true}));
      el.dispatchEvent(new Event('change',{bubbles:true}));
    }
  });
  assert.equal(await page.locator('#brush').inputValue(),'wet-01');
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x-45,y);await page.mouse.down();
  await page.waitForSelector('#drawingPreparation');
  assert.equal(await page.locator('.surface').evaluate(el=>el.inert),true);
  await page.evaluate(()=>window.resumeInk());
  await page.waitForFunction(()=>!document.querySelector('.surface').inert);
  await page.mouse.move(x+45,y);await page.mouse.up();
  assert.equal(await canvas.getAttribute('data-revision-id'),before);
  assert.equal(await page.locator('#drawingPreparation').isVisible(),false);
  assert.ok(['WebGL2','WebGPU'].includes(await canvas.getAttribute('data-backend')));
  await page.mouse.move(x-45,y);await page.mouse.down();
  await page.mouse.move(x+45,y+10,{steps:6});await page.mouse.up();
  const at=Date.now();
  await page.waitForFunction(()=>!document.querySelector('#undo').disabled&&!window.__illustroPerformance.isDrawingBusy());
  const elapsed=Date.now()-at;
  const revision=await canvas.getAttribute('data-revision-id');
  assert.notEqual(revision,before);
  await page.evaluate(async()=>{
    const {renderer,controller}=window.__illustroPerformance.probe();
    window.inkSurface=controller.selectedLayer.surface.descriptor.surfaceId;
    window.firstPixels=await renderer.read(window.inkSurface);
    if(!window.firstPixels.some((v,i)=>i%4===3&&v))throw Error('Missing watercolor');
  });
  const verifyPixels=async painted=>assert.equal(await page.evaluate(async painted=>{
    const actual=await window.__illustroPerformance.probe().renderer.read(window.inkSurface);
    return actual.length===window.firstPixels.length&&actual.every((v,i)=>v===(painted?window.firstPixels[i]:0));
  },painted),true,'layer pixels');
  // The revision changes on admission, before history has applied its pixels.
  const waitRevision=id=>page.waitForFunction(value=>document.querySelector('#canvas').dataset.revisionId===value&&
    document.querySelector('#canvas').dataset.historyBusy==='false'&&
    !window.__illustroPerformance.isDrawingBusy(),id);
  await click('undo');await waitRevision(before);await verifyPixels(false);
  await click('redo');await waitRevision(revision);await verifyPixels(true);
  // A cached raster Undo can skip prepareHistory. Fail restore first so
  // recovery rebuilds the projection and the next Undo needs preparation.
  // Neither failure may advance the document or change its pixels.
  for(const [index,stage] of ['restore','prepare'].entries()){
    await page.evaluate(stage=>{
      const {renderer,session}=window.__illustroPerformance.probe();
      window.failedStage=null;
      const fail=async()=>{window.failedStage=stage;throw Error('Injected '+stage+' failure');};
      if(stage==='prepare')renderer.prepareHistory=fail;
      else session.restore=fail;
    },stage);
    await click('undo');
    await page.waitForFunction(()=>!window.__illustroPerformance.read().historyNavigation.pending);
    assert.equal(await page.evaluate(()=>window.failedStage),stage,'injected failure must run');
    const history=await page.evaluate(()=>window.__illustroPerformance.read().historyNavigation);
    assert.equal(history.failures,index+1);
    assert.equal(history.lastFailure,'Injected '+stage+' failure');
    assert.equal(history.fault,null,'history recovery');
    assert.equal(await canvas.getAttribute('data-revision-id'),revision);
    assert.equal(await page.locator('#undo').isDisabled(),false);
    await verifyPixels(true);
  }
  await click('undo');await waitRevision(before);await verifyPixels(false);
  await click('redo');await waitRevision(revision);await verifyPixels(true);
  assert.deepEqual(errors,[]);
  console.log('Held pointer ignored. First watercolor and recovered Undo/Redo',elapsed,'ms');
}finally{await browser.close();}
