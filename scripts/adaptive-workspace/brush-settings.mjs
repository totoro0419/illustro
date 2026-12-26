// Exercise redundant entry points without touching the document or selecting
// a second preset. Launch on a fresh production build.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true,locale:'ja-JP',reducedMotion:'reduce'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const $=s=>p.locator(s),tap=s=>$(s).tap(),panel=()=>$('#rightDock').getAttribute('data-panel');
 await p.goto(process.argv[2]+'#home');await tap('#ihStart');await tap('#ihNewCreate');
 await p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
 const initial=await $('#canvas').getAttribute('data-revision-id');
 for(const id of ['smudge','softBlur','fingerDrag']){
   await tap('#'+id);const preset=await $('#brush').inputValue();
   assert.match(preset,/^wet-/);
   await tap('#studioLayerTarget');
   const detail='#studioContext [data-command=detail]';
   if(await $(detail).isVisible())await tap(detail);else await tap('#'+id);
   console.log(id,preset,await panel());
   assert.equal(await panel(),'documentBox');
   await $('[data-tool-panel=smudge][open]:visible').waitFor();
   assert.equal(await $('#'+id).getAttribute('aria-pressed'),'true');
   await tap('#'+id);await $('#rightDock.open').waitFor({state:'hidden'});
   await tap('#studioBrush');await tap('#quickBrushSettings');
   await $('[data-tool-panel=smudge][open]:visible').waitFor();
   assert.equal(await $('#brush').inputValue(),preset);
 }
 await tap('#paint');await p.keyboard.press('Control+k');
 const field=$('#commandSearchDialog input');await field.fill('試し描き');
 await p.locator('.c04-command-run').filter({hasText:'ブラシ設定と見本'}).tap();
 await $('#rightDock.with-workspace-details').waitFor();
 assert.equal(await $('#canvas').getAttribute('data-revision-id'),initial);
 assert.deepEqual(errors,[]);console.log('OK');
}finally{await browser.close()}
