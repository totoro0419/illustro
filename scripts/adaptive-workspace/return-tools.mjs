// Run against the normal build, with a clean browser profile and real buttons.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
 args:['--enable-unsafe-swiftshader','--disable-gpu','--disable-dev-shm-usage']});
const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,locale:'ja-JP',reducedMotion:'reduce'});
const errors=[];
p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
const click=s=>p.click('#'+s),layer=()=>p.getAttribute('#canvas','data-selected-layer-id');
const check=async(width,height,n)=>{
 await p.setViewportSize({width,height});await p.waitForTimeout(220);
 const items=await p.locator('#handBar>button:visible').evaluateAll(nodes=>nodes.map(b=>{
   const r=b.getBoundingClientRect();
   return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),b.id];
 }));
 const view=JSON.parse(await p.getAttribute('#canvas','data-view'));
 console.log(width,height,items.length,view.zoom,view.panX,view.panY);
 assert(Math.hypot(view.panX,view.panY)<1);
 assert(view.zoom*view.documentWidth<=view.cssWidth&&view.zoom*view.documentHeight<=view.cssHeight);
 assert.equal(items.length,n,JSON.stringify(items));
 const landscape=width>=560&&height<=500;
 assert.equal(new Set(items.map(a=>a[landscape?0:1])).size,1,JSON.stringify(items));
 for(const [x,y,w,h] of items)assert(x>=0&&y>=0&&x+w<=width+1&&y+h<=height+1&&w>=39&&h>=39,JSON.stringify(items));
};
try{
 await p.goto(process.argv[2]+'#home',{waitUntil:'domcontentloaded'});
 await click('ihStart');await click('ihNewCreate');
 await p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
 await check(390,844,8);
 const first=await layer();assert(first);
 await click('studioLayerTarget');await click('addLayerPage');
 await p.waitForFunction(id=>document.querySelector('#canvas').dataset.selectedLayerId!==id,first);
 await click('sheetClose');const second=await layer();assert(second);
 await click('studioColor');
 if(await p.isVisible('#quickColorPanel'))await click('quickColorPanel');
 await p.fill('#colorHex','#000000');await p.locator('#colorHex').press('Enter');await p.locator('#colorHex').blur();
 const ramp=()=>p.locator('#colorSlider0').evaluate(el=>el.style.getPropertyValue('--channel-ramp'));
 const guide=await ramp();assert(guide.includes('#ff0')&&guide.includes('#00f'));
 await p.fill('#colorHex','#cb4477');await p.locator('#colorHex').press('Enter');await p.locator('#colorHex').blur();
 await click('sheetClose');
 assert.equal(await ramp(),guide);
 const old=await p.getAttribute('#handSwapColor','data-hex');assert(old);
 await click('handSwapColor');assert.equal((await p.getAttribute('#handSwapColor','data-hex')).toLowerCase(),'#cb4477');
 await click('handSwapColor');assert.equal(await p.getAttribute('#handSwapColor','data-hex'),old);
 await check(320,568,7);await check(844,390,8);
 assert(!await p.isVisible('#paintReturn'));
 await click('handSwapColor');assert.equal((await p.getAttribute('#handSwapColor','data-hex')).toLowerCase(),'#cb4477');
 await click('handSwapColor');
 await check(640,320,7);assert(await p.isVisible('#paintReturn'));
 await p.setViewportSize({width:820,height:1180});await p.waitForTimeout(220);
 assert(await p.locator('#studioLayerTarget span').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=12));
 await p.setViewportSize({width:1280,height:800});await p.waitForTimeout(250);
 for(const id of [first,second]){
   await click('previousLayer');
   await p.waitForFunction(id=>document.querySelector('#canvas').dataset.selectedLayerId===id,id);
 }
 await check(390,844,8);
 await click('home');await click('ihRecentSize');
 assert.equal(await p.inputValue('#ihNewWidth'),'512');
 assert.equal(await p.inputValue('#ihNewHeight'),'384');
 assert.deepEqual(errors,[]);console.log('OK');
}finally{
 if(process.env.RETURN_SHOT)await p.screenshot({path:process.env.RETURN_SHOT});
 await browser.close();
}
