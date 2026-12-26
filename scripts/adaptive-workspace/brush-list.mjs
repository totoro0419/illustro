// Run against a production-style build in a clean context. Use --before to record the old behavior.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);url.hash='home';
const baseline=process.argv.includes('--before');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true,isMobile:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const click=s=>page.locator(s).click();
  const list=page.locator('.brush-catalog');
  const rows=list.locator('[data-brush-id]');
  await page.goto(url.href);
  await click('#ihStart');await click('#ihNewCreate');
  await page.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  if(!await list.isVisible())await click('#studioBrush');
  if(await page.isVisible('#quickBrushManage'))await click('#quickBrushManage');
  await click('.presetFilters button:nth-child(4)');await click('.studioCategories [data-group=all]');
  const total=await rows.count();assert.equal(total,150);
  await page.waitForFunction(()=>!document.querySelector('.brush-catalog [data-brush-id] .brush-catalog-sample').hasAttribute('data-preview-pending'));
  // DOM clicks intentionally isolate synchronous handler work. Frame intervals include
  // unrelated browser work; they are neither device input latency nor presentation time.
  const metrics=await page.evaluate(async()=>{
    const catalog=document.querySelector('.brush-catalog'),picker=document.querySelector('#brush');
    const ids=[...catalog.querySelectorAll('[data-brush-id]')].slice(0,2).map(b=>b.dataset.brushId);
    const next=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const results=[];
    for(const kind of ['switch','star']){
      const handler=[],frame=[];
      let reused=0;
      for(let i=0;i<18;i++){
        const id=ids[kind==='star'?1:1-i%2];
        const row=catalog.querySelector('[data-brush-id="'+id+'"]');
        const option=picker.options[0],canvas=row.querySelector('canvas');
        const star=row.nextElementSibling,prior=star.ariaPressed,selected=picker.value;
        const button=kind==='switch'?row:star;
        await next();
        const started=performance.now();button.click();handler.push(performance.now()-started);
        await next();frame.push(performance.now()-started);
        if(canvas.isConnected&&picker.options[0]===option)reused++;
        if(picker.value!==(kind==='switch'?id:selected))throw Error('Unexpected selection');
        if(kind==='star'&&catalog.querySelector('[data-brush-id="'+id+'"]').nextElementSibling.ariaPressed===prior)throw Error('Star did not toggle');
      }
      function stats(values){
        values.sort((a,b)=>a-b);
        return {median:(values[8]+values[9])/2,p90:values[16],max:values[17]};
      }
      results.push({kind,count:handler.length,reused,handler:stats(handler),frame:stats(frame)});
    }
    return results;
  });
  console.log(JSON.stringify(metrics));
  if(!baseline)for(const m of metrics)assert.equal(m.reused,m.count);
  const scroll=()=>list.evaluate(e=>e.scrollTop);
  const start=await list.evaluate(e=>{e.scrollTop=760;return e.scrollTop;});
  const find='.presetFilters [aria-label="検索・絞り込み"]';
  await click(find);await page.fill('#brushSearch','透明水彩');
  const found=await rows.count();assert.ok(found>0&&found<total);
  await click(find);
  console.log('Search results → after closing',found,await rows.count(),'scroll position',start,await scroll());
  if(!baseline){
    assert.equal(await page.locator('#studioInput #devicePressureHint').count(),1);
    assert.equal(await rows.count(),total);
    assert.equal(await scroll(),start);
    await click('.presetFilters [data-group=basic]');
    await rows.nth(1).click();
    const id=await page.inputValue('#brush');
    const samples=await list.locator('canvas').count();
    await click('#brushGalleryOpen');await click('#brushGalleryOpen');
    assert.equal(await list.locator('canvas').count(),samples);
    await click('.brush-catalog [aria-pressed=true][data-brush-id]');
    const details=page.locator('#brushBoxDetails');
    await details.waitFor();
    assert.equal(await details.locator('header strong').innerText(),await rows.nth(1).locator('span').first().innerText());
    assert.ok(await details.locator('#brushCurveChart circle').count()>=2);
    await click('#brushBoxDetails .workspace-detail-back');
    await details.waitFor({state:'hidden'});
    assert.equal(await page.inputValue('#brush'),id);
    await list.locator('.presetStar').nth(1).click();
    await click('.presetFilters [data-group=favorites]');
    assert.equal(await rows.count(),1);assert.equal(await page.inputValue('#brush'),id);
    await list.locator('.presetStar').click();
    assert.equal(await rows.count(),0);assert.equal(await page.inputValue('#brush'),id);
    await click('.presetFilters [data-group=basic]');
    await page.locator('.brush-catalog [data-brush-id="wet-01"]').tap();
    await page.waitForFunction(()=>document.querySelector('#brush').value==='wet-01');
    assert.equal(await page.inputValue('#brushGroup'),'basic');
    assert.equal(await list.locator('[data-brush-id][aria-pressed=true]').getAttribute('data-brush-id'),'wet-01');
    console.log('Brush list, detail, favorite and wet selection OK');
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
