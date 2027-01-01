// Chromium contacts exercise app event ordering. A physical tablet may withhold
// contacts before the browser receives them. This test cannot measure that gap.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--disable-gpu','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true,locale:'ja-JP',reducedMotion:'reduce'});
 const c=p.locator('#canvas'),head=()=>c.getAttribute('data-revision-id');
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const url=new URL(process.argv[2]);url.hash='home';
 await p.goto(url.href);await p.tap('#ihStart');await p.tap('#ihNewCreate');
 await p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&
  !document.getElementById('save').disabled&&document.getElementById('canvas').dataset.backend==='WebGL2');
 await p.tap('#workspaceLayers');await p.tap('#studioBrush');
 await p.tap('#quickBrush [data-preset="foundation-round-pen"]');
 const before=await head(),r=await c.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
 const session=await p.context().newCDPSession(p);
 const pen=(type,dx,force)=>session.send('Input.dispatchMouseEvent',{
   type,x:x+dx,y,pointerType:'pen',button:'left',buttons:force?1:0,force,clickCount:1
 });
 await pen('mousePressed',-42,.2);await pen('mouseMoved',-21,.5);await pen('mouseMoved',0,.9);
 await pen('mouseMoved',42,.35);await pen('mouseReleased',42,0);
 await p.waitForFunction(prev=>{
   const c=document.getElementById('canvas').dataset;
   return c.revisionId!==prev&&c.historyBusy==='false'&&!document.querySelector('#undo').disabled;
 },before);
 const after=await head();
 assert.equal(await p.getAttribute('#rightDock','data-panel'),'layers');
 await p.tap('#smartFill');
 const contacts=[{x:x-45,y:y-65},{x:x+45,y:y-65},{x,y:y+65}].map((v,i)=>({...v,id:i+1}));
 async function gesture(n,expected){
   await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:contacts.slice(0,n)});
   await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await p.waitForFunction(id=>{
     const c=document.getElementById('canvas').dataset;
     return c.revisionId===id&&c.historyBusy==='false';
   },expected,{timeout:10000});
   await p.waitForTimeout(350);
   assert.equal(await head(),expected,'a stray fill or second command changed the document');
 }
 await gesture(2,before);await gesture(3,after);
 assert.deepEqual(errors,[]);
 console.log('Pen after local selection, two and three contacts with fill active OK');
}finally{await browser.close();}
