// Production DOM and real touch/mouse events. Only progress/diagnostic messages
// are simulated. No document content, history or save data is changed by probes.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const out=process.argv[3];
if(out)fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
 args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage','--disable-gpu']});
try{
 const errors=[],p=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true,locale:'ja-JP',reducedMotion:'reduce'});
 p.setDefaultTimeout(15000);
 p.on('pageerror',e=>errors.push(e.message));
 const $=s=>p.locator(s),click=s=>$(s).click();
 const shot=async name=>{if(out)await p.screenshot({path:out+'/'+name+'.png',animations:'disabled'});};
 const frame=()=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
 const note=msg=>p.evaluate(msg=>{document.getElementById('status').textContent=msg;},msg);
 const rects=()=>p.evaluate(()=>[...document.querySelectorAll('#app>.topbar button,#app>.drawing-controls button,#size,#brushOpacity,#rightDock,.tool-button,#canvas')].filter(e=>e.offsetWidth&&!e.closest('#workspaceFeedback'))
   .map(e=>{const r=e.getBoundingClientRect();return [e.id,Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)];}));
 async function check(){
  const result=await p.evaluate(()=>{
   const el=document.querySelector('#feedbackLine:not([hidden]),#feedbackCompact:not([hidden])');
   if(!el||!el.checkVisibility()||!el.offsetWidth)return 'missing';
   const r=el.getBoundingClientRect();
   if(r.y<0||r.bottom>document.querySelector('#app>.topbar').getBoundingClientRect().bottom+1)return 'outside toolbar';
   for(const o of document.querySelectorAll('#app>.topbar button:not(#fileActionsOpen),#app>.drawing-controls,#rightDock,#studioSelection,#canvas,#draftChoice,.tool-button')){
     if(!o.offsetWidth||!o.checkVisibility()||el.contains(o))continue;
     const t=o.getBoundingClientRect();
     if(t.left<r.right&&r.left<t.right&&r.top<t.bottom&&t.top<r.bottom)return o.id||o.className;
   }
   return '';
  });
  assert.equal(result,'','status overlaps '+result);
 }
 const tap=async s=>{const b=await $(s).boundingBox();assert.ok(b,s);await p.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);};
 await p.goto(process.argv[2]+'#home');await click('#ihStart');
 for(const dim of ['Width','Height'])await $('#ihNew'+dim).evaluate(e=>{e.value='512';e.dispatchEvent(new Event('input',{bubbles:true}));});
 await click('#ihNewCreate');
 await p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.getElementById('save').disabled);
 await tap('#undo');
 await p.waitForFunction(()=>document.querySelector('#feedbackText').textContent.includes('戻せる操作'));
 await check();
 await click('#studioLayerTarget');await click('#layerQuickLock');
 await p.waitForFunction(()=>document.querySelector('#layerFullLock').ariaPressed==='true');
 await p.mouse.click(520,370);await $('#feedbackAction').waitFor();await check();await shot('locked');
 await click('#feedbackAction');await $('#layerFullLock').waitFor();assert.equal(await $('#layerFullLock').getAttribute('aria-pressed'),'true');
 await click('#layerFullLock');await p.waitForFunction(()=>document.querySelector('#layerFullLock').ariaPressed==='false');
 await click('#paint');
 for(const [width,height] of [[1280,800],[820,1180],[390,844],[320,568],[844,390],[390,465],[1440,900]]){
  await p.setViewportSize({width,height});await frame();
  if(await p.isVisible('#rightDock.open #sheetClose'))await click('#sheetClose');
  await frame();
  // Let rotation finish independently of the next notification.
  await p.waitForFunction(()=>document.querySelector('#canvas').getBoundingClientRect().top>=document.querySelector('#app>.topbar').getBoundingClientRect().bottom-1);
  const before=await rects();
  await p.evaluate(()=>{for(let i=0;i<8;i++)document.getElementById('status').textContent='読み込みに失敗しました。'+i;});
  await frame();await check();assert.deepEqual(await rects(),before);
  assert.match(await $('#feedbackFull').textContent(),/7$/);
  const b=await $('#size').boundingBox(),old=await $('#sizeNumber').inputValue();assert.ok(b);
  await p.mouse.move(b.x+b.width*.32,b.y+b.height/2);await p.mouse.down();
  await note('画像の読み込みに失敗しました。ファイルを確認してください。');
  await p.mouse.move(b.x+b.width*.61,b.y+b.height/2,{steps:4});await check();
  await p.mouse.up();assert.notEqual(await $('#sizeNumber').inputValue(),old);
  await shot('feedback-'+width+'x'+height);
  if(width===320){
   await tap('#fileActionsOpen');await $('#feedbackFull').waitFor();
   assert.equal(await $('#feedbackFull').innerText(),'画像の読み込みに失敗しました。ファイルを確認してください。');
   await tap('#fileActionsOpen');await $('#feedbackFull').waitFor({state:'hidden'});
  }
  await note('前の状態に戻しました。');await frame();assert.equal(await $('#feedbackLine').isVisible(),false);
  if(width===390&&height===844){
   await p.keyboard.press('Control+x');await $('#feedbackCompact').waitFor();await check();
   await tap('#fileActionsOpen');await $('#feedbackResolve').waitFor();await shot('compact');
   await tap('#feedbackResolve');await p.waitForFunction(()=>document.querySelector('#selection').ariaPressed==='true');
   await $('#paint').evaluate(b=>b.click());
  }
  console.log('controls',width,height,'ok');
 }
 await click('#selection');await click('#quickSelectAll');
 await click('#studioSelection [data-command="transform"]');
 await p.waitForSelector('[data-edit-panel=transform] .transform-active-only:visible');
 await note('保存容量が不足しています。作品を閉じずに救出してください。');await frame();await check();await shot('transform');
 await click('#studioSelection [data-command="clear"]');
 await p.evaluate(()=>{
   const progress=document.createElement('button');progress.id='testProgress';
   document.querySelector('#app').append(progress);progress.ariaBusy='true';
 });
 await p.waitForFunction(()=>!document.querySelector('#studioProgress').hidden);
 await check();
 await $('#testProgress').evaluate(e=>e.remove());
 await p.waitForFunction(()=>document.querySelector('#studioProgress').hidden);
 await note('描画できます。');await frame();
 assert.equal(await $('#feedbackLine').isVisible(),false);
 assert.deepEqual(errors,[]);
 console.log('transform, detached busy target and recovery ok');
}finally{await browser.close();}
