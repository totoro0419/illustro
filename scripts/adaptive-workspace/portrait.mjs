// Optional production smoke. Draw the original "Signal" illustration from
// pointer paths using tool controls. The detached SVG path samples geometry
// only. It never paints, imports a bitmap or touches the document model.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const [base,out='test-results/portrait']=process.argv.slice(2);
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage','--disable-gpu']});
const p=await browser.newPage({viewport:{width:1300,height:870},hasTouch:true,locale:'ja-JP',reducedMotion:'reduce'});
const errors=[];
p.on('pageerror',e=>errors.push(e.message));
const $=s=>p.locator(s),click=s=>$(s).click(),wait=ms=>p.waitForTimeout(ms);
const ready=()=>p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
const shot=async name=>{await wait(180);await p.screenshot({path:out+'/'+name+'.png',animations:'disabled',caret:'hide'})};
try{
 await p.goto(base+'#home');await click('#ihStart');
 await $('#ihNewName').fill(process.env.COMPASS_STUDY?'Meridian':process.env.COAST_STUDY?'Dusk':'Signal');
 for(const field of ['#ihNewWidth','#ihNewHeight']){
   await click(field);
   for(const digit of '640')await click('#studioNumberPad [data-key="'+digit+'"]');
   await click('#studioNumberPad [data-key=ok]');
   assert.equal(await $(field).inputValue(),'640');
 }
 await click('#ihTransparent');await click('#ihNewCreate');await ready();
 const doc=$('#canvas'), attr=k=>doc.getAttribute('data-'+k);
 const opening=()=>p.waitForFunction(()=>document.querySelector('#canvas').dataset.historyBusy==='false');
 await opening();
 const original=await attr('document-id');let n=0,swaps=0;
 const edit=async f=>{
   const prev=await attr('revision-id');await f();
   try{await p.waitForFunction(v=>document.querySelector('#canvas').dataset.revisionId!==v,prev,{timeout:7000});await opening();}
   catch(err){console.error('stuck',n,await $('#status').textContent(),await $('#rightDock').innerText().then(x=>x.slice(0,200)));throw err}
   ++n;
 };
 const show=async id=>{if(!await p.isVisible(id==='Color'?'#colorHex':'#addLayerPage'))await click(id==='Color'?'#colorPage':'#studioLayerTarget');};
 const color=async hex=>{
   const quick=$('#paintReturn [data-hex="#'+hex.toUpperCase()+'"]:visible:enabled').first();
   if(await quick.count()){
     await quick.click();
     assert((await $('#studioColor').getAttribute('aria-label')??'').toLowerCase().includes(hex.toLowerCase()));
     swaps++;return;
   }
   await show('Color');await $('#colorHex').fill('#'+hex);await $('#colorHex').press('Enter');await $('#colorHex').blur();
 };
 const add=async()=>{await show('LayerTarget');await edit(()=>click('#addLayerPage'));};
 const hide=async()=>{await show('LayerTarget');await edit(()=>$('#layerPageList .layer-visibility').first().click())};
 const stroke=async (path,closed=false)=>{
   const pts=await p.evaluate(([path,closed])=>{
     const e=document.createElementNS('http://www.w3.org/2000/svg','path');e.setAttribute('d',path+(closed?'Z':''));
     const r=document.querySelector('#canvas').getBoundingClientRect();
     const z=parseFloat(document.querySelector('#studioZoom').textContent)/100;
     const total=e.getTotalLength(),steps=Math.max(6,Math.ceil(total/(closed?7:6)));
     return Array.from({length:steps+1},(_,i)=>{const pt=e.getPointAtLength(i*total/steps);return [r.x+r.width/2+(pt.x-320)*z,r.y+r.height/2+(pt.y-320)*z]});
   },[path,closed]);
   await edit(async()=>{await p.mouse.move(...pts[0]);await p.mouse.down();
    for(const q of pts.slice(1))await p.mouse.move(...q);await p.mouse.up()});
 };
 const paint=async(c,...paths)=>{await color(c);for(const path of paths)await stroke(path,true)};
 const lines=async(c,...paths)=>{await color(c);for(const path of paths)await stroke(path)};
 const oval=(x,y,a,b=a)=>'M'+(x-a)+' '+y+'a'+a+' '+b+' 0 1 0 '+(a*2)+' 0a'+a+' '+b+' 0 1 0 -'+(a*2)+' 0';
 const navy='192742',orange='F46143',sky='B8DADB',blue='325872',light='FFF5DA',skin='FFC594',peach='E1886F';
 const lasso=async()=>{await click('#smartFill');await click('#fillMode');await click('#fillChoices [data-command=lasso]')};
 const png=async name=>{
  await click('#fileActionsOpen');await click('#exportImage');await click('#exportKinds [data-format=png]');
  let [d]=await Promise.all([p.waitForEvent('download'),click('#exportRun')]);await d.saveAs(out+'/'+name+'.png');
  if(await p.isVisible('#exportCancel'))await click('#exportCancel');
 };
 await wait(250); assert.equal(await attr('document-width'),'640'); console.log('scale',await $('#studioZoom').textContent(),await doc.boundingBox());
 if(process.env.COMPASS_STUDY){
   const {compassStudy}=await import('./compass-study.mjs');
   await compassStudy({p,$,click,lasso,lines,add,paint,oval,shot,png,ready,opening,color,doc,edit,out});
   assert.equal(await attr('document-id'),original);assert.deepEqual(errors,[]);
   console.log('Meridian, corrected and reopened',n,swaps);
 }else if(process.env.COAST_STUDY){
   const {coastStudy}=await import('./coast-study.mjs');
   await coastStudy({p,$,click,lasso,lines,add,paint,oval,shot,png,ready,opening});
   assert.equal(await attr('document-id'),original);
   assert.equal(await attr('layer-count'),'3');
   assert.deepEqual(errors,[]);
   assert(fs.readFileSync(out+'/Dusk.png').equals(fs.readFileSync(out+'/reopen.png')));
   console.log('Dusk, reopened export identical',n,swaps);
 }else{
 await lines(blue,'M140 370 Q80 180 260 110 C470 40 530 220 454 336 L390 443 Q349 490 275 420','M397 172 Q437 238 421 305 L458 350 L432 358','M285 435 L268 493 Q160 498 118 591','M359 456 L375 485 Q500 500 540 588','M262 309 Q353 276 435 302');
 await shot('rough');await hide();await add();await lasso();
 console.log('fill',await $('#fillMode').innerText());
 await paint(sky,'M0 0 H640 V640 H0');
 await paint(light,oval(365,285,257));
 await shot('background');console.log('background',n,await attr('layer-count'));

 await paint('F7B25E',oval(458,185,95));
 await paint(light,'M346 158 Q467 145 643 155 L642 164 Q547 156 346 158','M453 184 L642 176 L642 185');
 await add();
 await paint(navy,'M389 132 C270 56 121 136 114 288 Q104 396 32 399 Q102 416 141 372 Q106 450 60 446 Q154 487 210 428 L196 453 Q292 441 335 365 Q530 292 457 173 Q434 132 389 132');
 await paint(blue,'M110 397 Q177 354 158 266 Q165 159 280 113 Q180 177 199 285 Q214 378 110 397','M130 451 Q211 412 220 350 Q224 433 130 451');
 await paint(peach,'M277 334 Q297 426 244 509 L307 572 L413 507 Q365 469 377 397');
 await paint(skin,'M410 185 Q456 217 444 296 L474 345 L448 355 Q448 382 427 421 Q412 451 389 447 Q307 437 269 345 Q231 276 287 216 Z');
 await paint(peach,'M283 339 Q323 421 419 430 Q396 461 338 433 Q301 413 283 339','M421 302 Q436 313 440 334 L471 345 L446 353 L422 343',oval(357,347,33,13));
 await add();
 await paint(navy,'M258 347 Q185 249 226 172 Q286 73 393 109 Q509 131 465 250 Q456 207 416 195 Q462 241 460 272 Q421 235 386 226 L416 266 Q368 247 336 205 Q335 265 283 330 L303 392 Q265 375 258 347');
 await paint(blue,'M183 226 Q228 103 355 116 Q235 145 183 226','M276 126 Q387 74 445 164 Q376 121 276 126','M292 266 Q278 197 329 165 Q311 199 292 266');
 await paint(navy,'M363 267 Q390 245 421 258 Q396 255 365 274','M369 298 Q389 288 412 292 L425 283 Q421 299 403 300 Q391 295 369 298',oval(402,304,7,12),'M415 380 Q434 379 446 373 Q441 387 415 380');
 await paint(light,oval(405,299,3),'M441 306 L466 342 L460 341');
 await paint(orange,'M344 116 C218 103 193 216 206 323 L225 318 Q215 143 344 116',oval(238,328,63,72));
 await paint('AC3C3F',oval(231,333,50,61));
 await paint('FF9965',oval(220,327,44,55));
 await paint(orange,oval(217,328,34,42));
 await paint(light,'M200 326 L228 300 L220 321 L235 320 L207 357 L214 332');
 await add();
 await paint(navy,'M42 641 Q67 526 175 507 L238 478 Q348 503 403 475 Q534 481 593 641');
 await paint(blue,'M80 640 Q98 526 244 510 L291 639','M397 639 L446 528 Q505 519 563 640');
 await paint(orange,'M146 501 L192 436 Q294 500 418 447 Q450 481 446 525 L393 599 Q267 575 146 501');
 await paint('AC3C3F','M181 481 Q332 544 442 488 Q412 530 350 531 L408 553 L389 582 Q300 571 181 481');
 await paint('FF9965','M195 443 Q315 500 415 452 L421 467 Q302 519 195 443');
 await paint(light,oval(380,607,8),'M70 162 Q88 161 91 134 Q93 161 114 162 Q94 165 91 192 Q87 165 70 162','M511 360 Q535 359 540 327 Q543 360 567 360 Q541 361 540 393 Q536 362 511 360');
 await shot('flats');
 await click('#paint');
 // Correct a stray mark before the contour and highlights.
 await lines(navy,'M519 503 L553 530');
 await edit(()=>click('#undo'));
 await lines(navy,'M390 447 Q413 450 427 421 Q437 403 443 383','M432 353 Q437 355 439 354','M373 262 Q399 249 422 258','M136 641 Q131 596 162 557','M453 548 Q487 601 488 641');
 await lines(light,'M237 108 Q261 85 321 85','M182 291 Q201 261 232 262','M185 316 Q183 350 198 366','M219 468 Q296 494 325 489','M305 333 L316 328');
 await edit(()=>click('#undo'));await edit(()=>click('#redo'));
 await show('LayerTarget');
 const opacity=$('#layerOpacity');
 await edit(()=>opacity.press('ArrowLeft'));
 await shot('finished');await png('Illustro-Signal');
 await p.waitForSelector('#saveState[data-autosave-pending=false]',{state:'attached'});
 await click('#home');await p.waitForSelector('#ihContinue');await shot('return');await p.reload();await click('#ihContinue');await ready();await opening();
 assert.equal(await attr('document-id'),original);await shot('restored');await png('restored-export');
 assert.equal(await attr('layer-count'),'5');
 assert(swaps>0);
 assert.deepEqual(errors,[]);
 assert(fs.readFileSync(out+'/Illustro-Signal.png').equals(fs.readFileSync(out+'/restored-export.png')),'Export changed after restart');
 // Capture the same restored work through the real controls before further edits.
 if(process.env.PORTRAIT_STUDY==='1'){
  await click('#paint');
  if(!await p.isVisible('.brush-catalog'))await click('#brushPage');
  await shot('brush');
  await click('.brush-detail-open');await shot('detail');
  await show('Color');await shot('color');
  await show('LayerTarget');await shot('layers');
  await click('#selection');
  const r=await doc.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
  await p.mouse.move(x-110,y-75);await p.mouse.down();await p.mouse.move(x+90,y+100,{steps:8});await p.mouse.up();
  const clear='[aria-label="選択を解除"]:visible';
  await p.waitForSelector(clear);await shot('selection');
  await click('[data-command=transform]:visible');
  await p.waitForSelector('[data-edit-panel=transform] .transform-active-only:visible');await shot('transform');
  await edit(async()=>{await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+14,y+12,{steps:4});await p.mouse.up()});
  await click(clear);await click('#paint');
  await edit(()=>click('#undo'));
  await png('after-move-undo');
  assert(fs.readFileSync(out+'/Illustro-Signal.png').equals(fs.readFileSync(out+'/after-move-undo.png')),'Move Undo content mismatch');
  console.log('Move and Undo match');
  await click('#studioEffects');
  await click('[data-command=filters]:visible');
  const choose=p.locator('button:visible').filter({hasText:/^(種類を選ぶ|ガウスぼかし ▾)$/}).first();
  await choose.click();await shot('effects');
  const count=await $('.surface canvas').count();
  await click('.effect-library button:has([data-kind=gaussian]):visible >> nth=0');
  await $('.surface canvas').nth(count).waitFor({state:'attached'});await shot('blur');
  await click('#draftChoice button:text-is("破棄")');
  await $('.surface canvas').nth(count).waitFor({state:'detached'});
  await click('#paint');
  await p.setViewportSize({width:390,height:844});await wait(280);
  if(await p.isVisible('#rightDock.open #sheetClose'))await click('#sheetClose');
  await shot('phone');
  await click('#studioBrush');await p.waitForSelector('#quickBrush:popover-open [data-preset]');await shot('phonebrush');await p.keyboard.press('Escape');
  if(await p.isVisible('#sheetClose'))await click('#sheetClose');
  await p.setViewportSize({width:844,height:390});await wait(200);await shot('landscape');
  assert.deepEqual(errors,[]);
 }
 console.log('done',n,swaps,await attr('layer-count'),await attr('revision-id'));
 }
 }catch(error){await shot('error');throw error;}
 finally{await browser.close();}
