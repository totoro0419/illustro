// Sample the actual in-flight mark, not just selected state or duration.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  const click=selector=>page.locator(selector).click();
  await page.goto(process.argv[2]+'#home');
  await click('#ihStart');await click('[data-ih-preset="512x384"] >> nth=0');await click('#ihNewCreate');
  await page.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  const idle=()=>page.waitForFunction(()=>!document.querySelector('.studio-moving-mark')&&
    !document.getAnimations().some(a=>['illustro-panel','illustro-group','illustro-sheet'].includes(a.id)));
  await click('#studioLayerTarget');await idle();
  const travel=async(first,target,bar,content)=>{
    const result=await page.evaluate(async([first,target,bar,content])=>{
      const get=s=>document.querySelector(s),center=e=>{const r=e.getBoundingClientRect();return r.left+r.width/2;};
      const line=()=>get(bar+' .studio-moving-mark');
      const start=center(get(first));
      get(target).click();await Promise.resolve();
      const end=center(get(target));
      const flight=line()?.getAnimations().find(a=>a.id==='illustro-underline');
      if(!flight)return {first,target,error:'no flight',start,end,selected:get(bar).querySelector('[aria-selected=true],[aria-pressed=true]')?.id};
      flight.pause();flight.currentTime=0;
      const departure=center(line());
      const thickness=line().offsetHeight;
      flight.currentTime=48;
      const mid=center(line());
      const group=get(content)?.getAnimations().some(a=>a.id==='illustro-group');
      const painted=getComputedStyle(get(target)).backgroundImage;
      get(first).click();await Promise.resolve();
      const resumed=line()?center(line()):null;
      return {first,start,departure,mid,end,resumed,group,painted,thickness};
    },[first,target,bar,content]);
    const {start,end,departure,mid,resumed,group,painted}=result;
    console.log(result);
    assert(Math.abs(departure-start)<1);
    assert((mid-start)*(end-mid)>0);
    assert(resumed!==null&&Math.abs(resumed-mid)<1);
    assert.equal(result.thickness,2);assert(group);assert.equal(painted,'none');
    await idle();
  };
  await travel('#workspaceLayers','#brushPage','.workspace-tabs','#boxStack');
  await click('#brushPage');await idle();
  await travel('.presetFilters [data-group=basic]','.presetFilters [data-group=all]','.presetFilters','.brush-catalog');
  await click('#colorPage');await idle();
  await travel('#colorShowColor','#colorShowPalette','.color-mode-switch','#colorPaletteScreen');
  await travel('#colorModelHSV','#colorModelRGB','.color-models','#colorValueChannels');
  await click('#studioBrush');
  await travel('#quickBrush [data-section=basic]','#quickBrush [data-section=all]','#quickBrush .quick-bar','.quick-brush-list');
  await page.keyboard.press('Escape');
  await click('#workspaceLayers');await idle();
  const changed=await page.evaluate(async()=>{
    const list=document.querySelector('#layerPageList');
    const ids=()=>[...list.querySelectorAll('[data-layer-drop]')].map(r=>r.dataset.layerDrop);
    const before=ids();
    const added=await new Promise(resolve=>{
      const limit=setTimeout(()=>{observer.disconnect();resolve(false);},4000);
      const observer=new MutationObserver(()=>{
        if(ids().length<=before.length)return;
        observer.disconnect();clearTimeout(limit);
        const row=[...list.querySelectorAll('[data-layer-drop]')].find(r=>!before.includes(r.dataset.layerDrop));
        resolve(row?.getAnimations().some(a=>a.id==='illustro-layer-row'));
      });
      observer.observe(list,{childList:true});
      document.querySelector('#addLayerPage').click();
    });
    return added;
  });
  assert.equal(changed,true);
  await page.setViewportSize({width:390,height:800});
  if(!await page.locator('#sheetGrip').isVisible())await click('#studioLayerTarget');
  await idle();
  const sheet=await page.evaluate(async()=>{
    const g=document.querySelector('#sheetGrip'),dock=document.querySelector('#rightDock');
    const top=()=>dock.getBoundingClientRect().top;
    const flight=()=>dock.getAnimations().find(a=>a.id==='illustro-sheet');
    const small=top();
    g.click();await Promise.resolve();
    const a=flight();if(!a)return {small};
    a.pause();a.currentTime=60;
    const mid=top();g.click();await Promise.resolve();
    const back=top();await flight()?.finished;
    return {small,mid,back,end:top(),expanded:g.ariaExpanded};
  });
  console.log(sheet);
  assert(sheet.mid<sheet.small&&Math.abs(sheet.mid-sheet.back)<1&&Math.abs(sheet.end-sheet.small)<1);
  assert.equal(sheet.expanded,'false');
  await click('#sheetClose');await idle();
  await page.locator('#handTools').tap();
  await idle();
  const dismiss=await page.evaluate(()=>{
    const rail=document.querySelector('#toolShelf'),trigger=document.querySelector('#handTools');
    trigger.click();
    const leaving=rail.inert&&rail.checkVisibility()&&trigger.ariaExpanded==='false';
    trigger.click();return leaving&&!rail.inert&&rail.checkVisibility()&&trigger.ariaExpanded==='true';
  });
  assert(dismiss);await idle();
  await page.locator('#handTools').tap();await idle();
  assert(!await page.locator('#toolShelf').isVisible());
  await page.emulateMedia({reducedMotion:'reduce'});
  await click('#studioLayerTarget');await click('#sheetGrip');
  assert(!await page.evaluate(()=>document.getAnimations().some(a=>a.id==='illustro-sheet'||a.id==='illustro-panel')));
  assert.deepEqual(errors,[]);
  console.log('Studio tab travel, reversals, layer insertion, sheet, phone tools and reduced motion OK');
}finally{await browser.close();}
