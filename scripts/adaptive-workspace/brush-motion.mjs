// Fresh profile, production-style build. The simulated preference failure never touches documents.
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
 const list=p.locator('.brush-catalog'),stars=list.locator('.presetStar');
 if(!await list.isVisible())await p.click('#studioBrush');
 if(await p.isVisible('#quickBrushManage'))await p.click('#quickBrushManage');
 const favorites=()=>p.click('.presetFilters [data-group=favorites]');
 const ids=()=>list.locator('[data-brush-id]').evaluateAll(rows=>rows.map(r=>r.dataset.brushId));
 const point=async i=>{
  const rect=await stars.nth(i).boundingBox();return [rect.x+rect.width/2,rect.y+rect.height/2];
 };
 async function drag(a,b,action){
  const start=await point(a),end=await point(b);
  await p.mouse.move(...start);await p.mouse.down();
  await p.mouse.move(...end,{steps:5});
  await p.waitForSelector('.studio-brush-ghost');
  await p.waitForFunction(([x,y])=>{
    const el=document.querySelector('.studio-brush-ghost'),rect=el.getBoundingClientRect();
    const [dx,dy]=getComputedStyle(el).transformOrigin.split(' ').map(parseFloat);
    const scale=parseFloat(getComputedStyle(el).scale)||1;
    return Math.abs(rect.x+dx*scale-x)<2&&Math.abs(rect.y+dy*scale-y)<2;
  },end);
  if(action)await action(start);
  await p.mouse.up();
  assert.equal(await p.locator('.studio-brush-ghost,.brush-lifted,.brush-shift').count(),0);
 }
 await favorites();await list.locator('.catalogEmpty button').click();
 assert.equal(await p.inputValue('#brushGroup'),'all');
 await p.click('.presetFilters [data-group=basic]');
 const selected=await p.inputValue('#brush');
 for(let i=0;i<4;i++)await stars.nth(i).click();
 await favorites();
 const [a,b,c,d]=await ids();assert.equal(await stars.count(),4);
 await drag(0,3);assert.deepEqual(await ids(),[b,c,d,a]);
 await drag(2,0,s=>p.mouse.move(...s));assert.deepEqual(await ids(),[b,c,d,a]);
 await drag(0,1,()=>p.keyboard.press('Escape'));assert.deepEqual(await ids(),[b,c,d,a]);
 await drag(1,2,()=>p.mouse.move(10,10));assert.deepEqual(await ids(),[b,c,d,a]);
 await stars.first().press('ArrowDown');assert.deepEqual(await ids(),[c,b,d,a]);
 await p.click('#brushGalleryOpen');
 await drag(0,3);assert.deepEqual(await ids(),[b,d,a,c]);
 await list.locator('[data-brush-id]').nth(1).press('Shift+F10');
 await p.getByRole('button',{name:'一つ上へ',exact:true}).click();
 assert.deepEqual(await ids(),[d,b,a,c]);
 await p.emulateMedia({reducedMotion:'reduce'});
 await stars.first().tap();assert.deepEqual(await ids(),[b,a,c]);
 await p.evaluate(()=>{
  const set=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
   if(key==='illustro.brush-usage.v1')throw Error('no space');
   set.call(this,key,value);
  };
 });
 await stars.first().click();
 assert.match(await p.textContent('#brushLibraryStatus'),/次回に引き継げません/);
 assert.deepEqual(await ids(),[a,c]);
 assert.equal(await p.inputValue('#brush'),selected);
 await p.click('#studioLayerTarget');await p.click('#addLayerPage');await p.click('#addLayerPage');
 const layers=p.locator('#layerPageList .layer-row[data-layer-id]');
 const order=()=>layers.evaluateAll(rows=>rows.map(row=>row.dataset.layerId));
 const original=await order(),selectedLayer=()=>p.locator('#layerPageList .layer-row[aria-pressed=true]').getAttribute('data-layer-id');
 const first=await selectedLayer();
 async function dragLayer(from,to,escape=false){
  const start=await layers.nth(from).boundingBox(),end=await layers.nth(to).boundingBox();
  await p.mouse.move(start.x+14,start.y+16);await p.mouse.down();
  await p.mouse.move(end.x+14,end.y+16,{steps:5});
  await p.waitForSelector('.studio-layer-ghost');
  if(escape)await p.keyboard.press('Escape');
  await p.mouse.up();
  assert.equal(await p.locator('.studio-layer-ghost,.layer-dragging,.layer-reorder-shift').count(),0);
 }
 await dragLayer(1,0,true);assert.deepEqual(await order(),original);assert.equal(await selectedLayer(),first);
 await dragLayer(0,1);assert.deepEqual(await order(),[original[1],original[0],...original.slice(2)]);
 assert.deepEqual(errors,[]);
 console.log('Brush favorites, tail drop, return/cancel, grid, tap, keyboard/menu, storage failure and layer drag/cancel OK');
}finally{await browser.close();}
