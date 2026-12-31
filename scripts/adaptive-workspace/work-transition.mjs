// Two real documents in a clean browser profile, with a fully decoded card for each.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{
   window.trips=[];
   new MutationObserver(changes=>{
     for(const c of changes)for(const n of c.addedNodes)if(n.nodeType===1&&n.classList.contains('ih-artwork-flight'))
       window.trips.push({way:n.dataset.direction,hit:getComputedStyle(n).pointerEvents});
   }).observe(document,{subtree:true,childList:true});
 });
 const url=new URL(process.argv[2]);url.hash='home';
 await p.goto(url.href);
 const tap=s=>p.locator(s).first().tap();
 const ready=()=>p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
 const doc=()=>p.locator('#canvas').getAttribute('data-document-id');
 const trips=()=>p.evaluate(()=>window.trips);
 const idle=()=>p.waitForFunction(()=>!document.querySelector('.ih-artwork-flight,.ih-arriving'));
 const ids=[];
 for(const name of ['A','B']){
   await tap('#ihStart');await tap('[data-ih-preset="512x384"]');await p.fill('#ihNewName',name);await tap('#ihNewCreate');await ready();
   ids.push(await doc());
   await tap('#home');
   await p.waitForFunction(name=>document.querySelector('#ihResumeName').textContent===name&&document.querySelector('#ihCover img')?.naturalWidth>0,name);
 }
 await tap('#ihNavWorks');
 const card=i=>'[data-work-id="'+ids[i]+'"] .ih-work-preview';
 const select=async i=>{
   await p.waitForFunction(s=>document.querySelector(s+' img')?.naturalWidth>0,card(i));
   await tap(card(i));await ready();assert.equal(await doc(),ids[i]);await idle();
 };
 const back=async()=>{
   await p.goBack();await p.waitForSelector('#ihWorkGrid');await idle();
 };
 await p.fill('#ihWorkSearch','A');
 await select(0);
 console.log('opened',await trips());
 await back();
 assert.equal(await p.inputValue('#ihWorkSearch'),'A');
 assert(await p.locator(card(0)).evaluate(el=>el===document.activeElement));
 console.log('returned',await trips());
 assert.deepEqual((await trips()).map(t=>t.way),['open','back']);
 assert((await trips()).every(t=>t.hit==='none'));
 await p.fill('#ihWorkSearch','');
 await p.emulateMedia({reducedMotion:'reduce'});
 await select(1);await back();
 assert.equal((await trips()).length,2);
 await p.emulateMedia({reducedMotion:'no-preference'});
 await p.evaluate(()=>document.documentElement.setAttribute('data-illustro-reduced-motion',''));
 await select(0);await back();assert.equal((await trips()).length,2);
 await p.evaluate(()=>document.documentElement.removeAttribute('data-illustro-reduced-motion'));
 await select(1);await p.setViewportSize({width:900,height:760});await back();
 assert.deepEqual((await trips()).map(t=>t.way),['open','back','open']);
 // Delay reading, then separately delay storage binding after the read.
 // Both cancellation windows must accept a different document immediately.
 for(const phase of ['library-load','library-bind']){
   await p.evaluate(phase=>{
     const post=Worker.prototype.postMessage;
     Worker.prototype.postMessage=function(msg,...options){
       if(msg.type!==phase)return post.call(this,msg,...options);
       Worker.prototype.postMessage=post;
       window.releaseRequest=()=>post.call(this,msg,...options);
     };
   },phase);
   await tap(card(0));
   await p.waitForFunction(()=>!!window.releaseRequest);
   await p.waitForTimeout(280);
   assert.equal(await p.locator('.ih-artwork-flight[data-direction=open],.ih-artwork-crop,.ih-artwork-still').count(),1);
   await tap('#openingHome');
   assert.equal(await p.locator('.ih-artwork-flight,.ih-artwork-crop,.ih-artwork-still').count(),0);
   await tap('#ihNavWorks');
   await tap(card(1));
   await p.evaluate(()=>{window.releaseRequest();delete window.releaseRequest;});
   await ready();
   assert.equal(await doc(),ids[1]);
   if(phase==='library-bind'){
     const canvas=p.locator('#canvas'),revision=await canvas.getAttribute('data-revision-id');
     const box=await p.locator('#canvasArea .surface').boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
     await p.mouse.move(x-30,y);await p.mouse.down();await p.mouse.move(x+30,y+20,{steps:5});await p.mouse.up();
     await p.waitForFunction(r=>document.querySelector('#canvas').dataset.revisionId!==r&&
       document.querySelector('#saveState').dataset.autosavePending==='false',revision);
     assert.equal(await doc(),ids[1]);
     assert.equal(await canvas.getAttribute('data-committed-strokes'),'1');
     const beforeReturn=(await trips()).length;
     await back();
     assert.equal((await trips()).length,beforeReturn,'Edited work must not shrink into a stale preview');
     await select(0);assert.equal(await canvas.getAttribute('data-committed-strokes'),'0');
     await back();await select(1);assert.equal(await canvas.getAttribute('data-committed-strokes'),'1');
   }else {await idle();await back();}
   console.log('Cancelled and switched during',phase);
 }
 assert.deepEqual(errors,[]);
 console.log('Transitions verified',await trips());
}finally{await browser.close();}
