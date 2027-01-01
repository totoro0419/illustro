// A layer-specific pigment must remain accessible after other colors crowd
// it off the global strip. Use only the normal controls, even on the phone.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage','--disable-gpu']});
try{
 const p=await browser.newPage({viewport:{width:1320,height:850},hasTouch:true,locale:'ja-JP',reducedMotion:'reduce'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const $=s=>p.locator(s),tap=s=>$(s).tap();
 await p.goto(process.argv[2]+'#home');await tap('#ihStart');await tap('[data-ih-preset="512x384"] >> nth=0');
 await tap('#ihNewCreate');
 await p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
 const attr=k=>$('#canvas').getAttribute('data-'+k);
 const first=await attr('selected-layer-id');
 const pigment=async(hex,i)=>{
   if(!await $('#colorHex').isVisible())await tap('#colorPage');
   await $('#colorHex').fill(hex);await $('#colorHex').press('Enter');await $('#colorHex').blur();
   const v=await attr('revision-id'),r=await $('#canvas').boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2+i*14;
   await p.mouse.move(x-35,y);await p.mouse.down();await p.mouse.move(x+25,y+7,{steps:5});await p.mouse.up();
   await p.waitForFunction(v=>document.querySelector('#canvas').dataset.revisionId!==v,v);
 };
 const value='#9B4C20',ink='[data-layer-ink="'+value+'"]';
 await pigment(value,0);await tap('#studioLayerTarget');await tap('#addLayerPage');
 await p.waitForFunction(v=>document.querySelector('#canvas').dataset.selectedLayerId!==v,first);
 const colors=['#644080','#5598FF','#493120','#358262','#EA9032','#995366','#252E4B'];
 for(const [i,c] of colors.entries())await pigment(c,i);
 assert.equal(await $('#paintReturn '+ink).count(),0);
 const active=()=>$('#studioColor').getAttribute('aria-label'),before=await active();
 await tap('#previousLayer');await p.waitForFunction(v=>document.querySelector('#canvas').dataset.selectedLayerId===v,first);
 assert.equal(await active(),before);
 await $('#paintReturn '+ink).waitFor();
 assert.equal(await $('#paintReturn button:nth-child(2)').getAttribute('data-layer-ink'),value);
 const latest=await attr('revision-id');
 await p.setViewportSize({width:390,height:844});
 await p.waitForTimeout(240);
 if(await $('#sheetClose').isVisible())await tap('#sheetClose');
 await tap('#studioColor');await tap('#quickColor '+ink);
 assert((await active()).toUpperCase().includes(value));
 assert.equal(await attr('revision-id'),latest);
 assert.deepEqual(errors,[]);console.log('Layer, desktop and phone, color restored without changing the work');
}finally{await browser.close()}
