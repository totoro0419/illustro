// Rotate a real pen line through the document's four central tile corners.
// Sample the browser composite, including CSS transforms, not the source pixels.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
 args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage','--disable-gpu']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true,reducedMotion:'reduce'});
 page.setDefaultTimeout(60000);
 await page.goto(url.href);await page.click('#ihStart');
 for(const k of ['Width','Height'])await page.locator('#ihNew'+k).evaluate(e=>{
  e.value='1024';e.dispatchEvent(new Event('input',{bubbles:true}));
 });
 await page.click('#ihNewCreate');
 await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&
  document.querySelector('#canvas').dataset.backend==='WebGL2');
 const canvas=page.locator('#canvas'),revision=()=>canvas.getAttribute('data-revision-id');
 const box=await canvas.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2,initial=await revision();
 await page.mouse.move(x-240,y);await page.mouse.down();await page.mouse.move(x+240,y,{steps:20});await page.mouse.up();
 await page.waitForFunction(id=>{
  const c=document.querySelector('#canvas').dataset;
  return c.revisionId!==id&&c.historyBusy==='false';
 },initial);
 const ink=await revision();await page.mouse.move(5,5);
 const session=await page.context().newCDPSession(page);
 const touch=(type,touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints});
 const pair=(r,t)=>[-1,1].map((s,i)=>({id:i+1,x:x+s*r*Math.cos(t),y:y+s*r*Math.sin(t)}));
 for(let j=0;j<2;j++){
  await touch('touchStart',pair(45,0));
  for(let i=1;i<=12;i++)await touch('touchMove',pair(45+13*i,i*.025));
  await touch('touchEnd',[]);
  await page.waitForTimeout(800); // allow the gesture and retained view to settle
  assert.equal(await revision(),ink);
 }
 const zoom=Number(await page.inputValue('#zoomPercent')),angle=Number(await page.inputValue('#angleDegree'));
 assert.ok(zoom>=950&&zoom<=1500&&Math.abs(angle-34)<4,'pinch and rotation did not reach test scale');
 const png=await page.screenshot({clip:{x:Math.round(x)-128,y:Math.round(y)-128,width:256,height:256}});
 const scores=await page.evaluate(async({data,angle})=>{
  const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
  const ctx=new OffscreenCanvas(256,256).getContext('2d');ctx.drawImage(img,0,0);
  const rgb=ctx.getImageData(0,0,256,256).data,t=angle*Math.PI/180,c=Math.cos(t),s=Math.sin(t);
  function light(u,v){
   const i=4*(Math.round(127.5+c*u-s*v)+256*Math.round(127.5+s*u+c*v));
   return (rgb[i]+2*rgb[i+1]+rgb[i+2])/4;
  }
  // A one-pixel seam can pass between pixel centers. Search a narrow band
  // and compare its peak with ink on both sides, along both tile axes.
  function seam(axis){
   const sample=(a,b)=>axis?light(a,b):light(b,a);
   let sum=0,n=0;
   for(let a=-32;a<=32;a++)if(Math.abs(a)>10){
    let peak=0;
    for(let b=-4;b<=4;b+=.5)peak=Math.max(peak,sample(a,b));
    sum+=peak-(sample(a,-8)+sample(a,8))/2;n++;
   }
   return Math.round(sum/n);
  }
  return {contrast:light(15,100)-light(15,18),along:seam(true),across:seam(false)};
 },{data:png.toString('base64'),angle});
 console.log({zoom,angle,...scores});
 assert.ok(scores.contrast>80,'expected a dark stroke on lighter paper');
 assert.ok(Math.max(scores.along,scores.across)<8,'visible bright line inside rotated ink');
 // A settled view must not cover newer ink with a stale rotated bitmap.
 const sample=async()=>{
  await page.waitForTimeout(500);
  const png=await page.screenshot({clip:{x:Math.round(x)-4,y:Math.round(y)-194,width:8,height:8}});
  return page.evaluate(async data=>{
   const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
   const ctx=new OffscreenCanvas(8,8).getContext('2d');ctx.drawImage(img,0,0);
   return ctx.getImageData(0,0,8,8).data.reduce((v,x,i)=>i%4===1?v+x:v,0)/64;
  },png.toString('base64'));
 };
 async function edit(action){
  const old=await revision();await action();
  await page.waitForFunction(id=>{
   const c=document.querySelector('#canvas').dataset;
   return c.revisionId!==id&&c.historyBusy==='false';
  },old);
  return sample();
 }
 const before=await sample(),after=await edit(async()=>{
  await page.mouse.move(x-70,y-190);await page.mouse.down();
  await page.mouse.move(x+70,y-190,{steps:8});await page.mouse.up();await page.mouse.move(5,5);
 });
 const undone=await edit(()=>page.click('#undo')),redone=await edit(()=>page.click('#redo'));
 console.log({before,after,undone,redone});
 assert.ok(before-after>80&&Math.abs(undone-before)<5&&Math.abs(redone-after)<5,
  'rotated canvas did not show ink, undo and redo in order');
}finally{await browser.close();}
