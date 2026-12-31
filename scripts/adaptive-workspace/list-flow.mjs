// New profile only. Exercise real list state and sample the animations mid-flight.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true,isMobile:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(20000);
 await p.goto(url.href);
 await p.click('#ihStart');await p.click('#ihNewCreate');
 await p.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
 const wait=()=>p.waitForFunction(()=>!document.getAnimations().some(a=>a.id.startsWith('illustro-')));
 await p.click('#studioLayerTarget');
 for(let i=0;i<3;i++)await p.click('#addLayerPage');
 await wait();
 const enter=async(button,list)=>p.evaluate(async([button,list])=>{
   document.querySelector(button).click();await Promise.resolve();
   const group=document.querySelector(list);
   const steps=group.getAnimations({subtree:true}).filter(a=>a.id==='illustro-list-open');
   const first=steps[0];if(!first)return {count:0};
   first.pause();first.currentTime=first.effect.getTiming().delay+36;
   const opacity=+getComputedStyle(first.effect.target).opacity;
   first.play();
   return {count:steps.length,opacity,delays:steps.map(a=>a.effect.getTiming().delay),cue:group.getAnimations({subtree:true}).some(a=>a.id==='illustro-selected-ink')};
 },[button,list]);
 const brush=await enter('#brushPage','.brush-catalog');console.log('brush open',brush);
 assert(brush.count>=2&&brush.count<=24&&brush.delays[0]<brush.delays[1]&&brush.opacity>.38&&brush.opacity<1);
 await wait();
 const grid=await p.evaluate(()=>{
   const button=document.querySelector('#brushGalleryOpen'),row=document.querySelectorAll('.brush-catalog [data-brush-id]')[1];
   const start=row.getBoundingClientRect().left;
   button.click();
   const list=row.parentElement;
   const sample=time=>{
     const frames=list.getAnimations({subtree:true}).filter(a=>a.id==='illustro-row-position');
     for(const a of frames){a.pause();a.currentTime=time;}
     const boxes=frames.map(a=>a.effect.target.getBoundingClientRect());
     if(boxes.length<4)throw Error('missing brush movements');
     for(const [i,a] of boxes.entries())for(const b of boxes.slice(i+1)){
       if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>.6&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.6)
         throw Error('brushes overlap at '+time);
     }
     return row.getBoundingClientRect().left;
   };
   const mid=sample(40);
   button.click();
   const reversed=sample(0);
   for(const ms of [45,95,142,210])sample(ms);
   button.click();
   for(const ms of [20,55,96,115,149,210])sample(ms);
   button.click();
   for(const ms of [15,44,80,97,120,164,210])sample(ms);
   for(const a of list.getAnimations({subtree:true}))if(a.id==='illustro-row-position')a.finish();
   return {start,mid,reversed};
 });
 console.log('grid reversal',grid);assert(grid.mid>grid.start&&Math.abs(grid.mid-grid.reversed)<1);
 await wait();
 const visible=p.locator('.brush-catalog [data-brush-id]');
 const active=await p.inputValue('#brush');
 const held=await visible.nth(1).boundingBox();
 // Keep the interrupted gesture in a single event-loop turn, so a busy
 // test host cannot accidentally turn it into a real 530ms press.
 const progress=await visible.nth(1).evaluate(button=>{
   const sample=button.querySelector('.brush-catalog-sample');
   const send=(type,x)=>button.dispatchEvent(new PointerEvent(type,{button:0,isPrimary:true,clientX:x,clientY:20}));
   send('pointerdown',24);
   const a=sample.getAnimations({subtree:true}).find(a=>a.id==='illustro-hold');
   a.pause();a.currentTime=330;
   const amount=new DOMMatrixReadOnly(getComputedStyle(sample,'::before').transform).m11;
   send('pointermove',42);send('pointerup',42);
   return {amount,cancelled:a.playState==='idle'};
 });
 console.log('hold',progress);assert(progress.amount>.4&&progress.amount<.6&&progress.cancelled);
 assert(!await p.locator('#brushBoxBody .presetMenu').isVisible());
 await p.mouse.move(held.x+24,held.y+20);await p.mouse.down();
 await p.locator('#brushBoxBody .presetMenu').waitFor();await p.mouse.up();
 assert.equal(await p.inputValue('#brush'),active);await p.keyboard.press('Escape');
 const search=await p.evaluate(()=>{
   document.querySelector('[aria-controls=brushSearchPanel]').click();
   const el=document.querySelector('#brushSearch');
   return el===document.activeElement&&el.getAnimations().some(a=>a.id==='illustro-search-field');
 });
 assert(search);
 await p.fill('#brushSearch','n0-match-here');await p.locator('.catalogEmpty').waitFor();
 await p.keyboard.press('Escape');await p.keyboard.press('Escape');
 assert(!await p.isVisible('#brushSearch'));
 await p.click('.brush-detail-open');
 const detail=p.locator('.workspace-details-pane[data-owner-panel=brushBox]:visible');
 await detail.waitFor();
 for(const [index,selector,id] of [[1,'.taper-options button','taper-sample'],[2,'.tip-shapes button','tip-choice']]){
   await detail.locator('.brushSection > summary').nth(index).click();
   const choice=detail.locator(selector+':not([aria-pressed=true])').first();
   await choice.waitFor();
   const animated=await choice.evaluate((button,id)=>{
     button.click();return button.querySelector('svg').getAnimations().some(a=>a.id==='illustro-'+id);
   },id);
   assert(animated,id);
 }
 await detail.locator('.workspace-detail-back').click();
 await detail.waitFor({state:'hidden'});
 await wait();
 const layers=await enter('#workspaceLayers','#layerPageList');console.log('layer open',layers);
 assert(layers.count>=3&&layers.delays[0]<layers.delays[1]&&layers.cue);
 await wait();
 const shift=await p.evaluate(()=>{
   const list=document.querySelector('#layerPageList'),row=list.firstElementChild;
   const move=key=>row.querySelector('.layer-grip').dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));
   move('ArrowDown');
   const moved=list.children[1]===row&&row.getAnimations().some(a=>a.id==='illustro-row-position');
   move('ArrowUp');return moved&&list.firstElementChild===row;
 });
 assert(shift);await wait();
 const filter=await p.evaluate(()=>{
   document.querySelector('[aria-controls=inlineLayerFilters]').click();
   const field=document.querySelector('#layerSearch');
   const list=document.querySelector('#layerPageList'),row=list.children[1];
   field.value=row.querySelector('.layer-name').textContent;field.dispatchEvent(new Event('input'));
   const stayed=list.children[0].dataset.layerDrop===row.dataset.layerDrop;
   const moved=list.children[0].getAnimations().some(a=>a.id==='illustro-row-position');
   field.value='no-match';field.dispatchEvent(new Event('input'));
   const empty=list.getAnimations().some(a=>a.id==='illustro-no-results');
   field.value='';field.dispatchEvent(new Event('input'));
   return {stayed,moved,empty};
 });
 console.log('filter',filter);assert(filter.stayed&&filter.moved&&filter.empty);
 await p.click('[data-layer-command=layerGroupSelected]');
 await p.waitForSelector('#layerPageList .layer-folder-toggle');
 await wait();
 const folder=await p.evaluate(()=>{
   const list=document.querySelector('#layerPageList');
   const fold=()=>list.querySelector('.layer-folder-toggle').click();
   const count=list.childElementCount;fold();
   const closed=list.childElementCount,moved=list.getAnimations({subtree:true}).some(a=>a.id==='illustro-row-position');
   fold();
   return {count,closed,moved,opened:list.childElementCount,revealed:list.getAnimations({subtree:true}).some(a=>a.id==='illustro-list-insert')};
 });
 console.log('folder',folder);assert(folder.closed<folder.count&&folder.opened===folder.count&&folder.moved&&folder.revealed);
 await p.setViewportSize({width:390,height:820});
 await wait();
 if(await p.isVisible('#sheetClose'))await p.tap('#sheetClose');
 await wait();
 await p.evaluate(()=>{
   const pop=document.querySelector('#quickBrush');
   pop.addEventListener('toggle',()=>{
     window.seenQuick=pop.querySelector('.quick-brush-list').getAnimations({subtree:true}).some(a=>a.id==='illustro-list-open');
   },{once:true});
 });
 await p.tap('#studioBrush');await p.waitForSelector('#quickBrush:popover-open');
 await p.waitForFunction(()=>window.seenQuick);
 await p.keyboard.press('Escape');await wait();
 await p.emulateMedia({reducedMotion:'reduce'});
 await p.tap('#studioLayerTarget');assert(await p.isVisible('#layerPageList'));
 assert(!await p.evaluate(()=>document.getAnimations().some(a=>a.id.startsWith('illustro-list-'))));
 assert.deepEqual(errors,[]);
 console.log('List choreography, long press, search, layer filtering, folders, mobile and reduced motion OK');
}finally{await browser.close();}
