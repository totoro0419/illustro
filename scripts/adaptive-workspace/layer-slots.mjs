// Compare the same pressure samples on two built brush-rt modules.
// node scripts/adaptive-workspace/layer-slots.mjs [previous/packages/brush-rt/dist]
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const current=fileURLToPath(new URL('../../packages/brush-rt/dist/',import.meta.url));
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
 args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
try{
 const after=await run(current);
 assert.equal(after.first.images,after.first.tiles);
 assert.ok(after.first.tiles>1);
 if(process.argv[2]){
  const before=await run(resolve(process.argv[2]));
  assert.deepEqual(after.frames,before.frames);
  console.log('Reference',before.first,'All layer and composite checksums match');
 }
 console.log('Current',after.first,'Frames',after.frames.length);
}finally{await browser.close();}
async function run(root){
 const page=await browser.newPage();
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const pathname=new URL(route.request().url()).pathname;
  if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html>'});
  if(!/^\/(rt|legacy)\/[\w.-]+\.mjs$/.test(pathname))return route.abort();
  const body=await readFile(resolve(root,'.'+pathname));
  return route.fulfill({contentType:'text/javascript',body});
 });
 try{
  await page.goto('http://127.0.0.1/');
  const result=await page.evaluate(async()=>{
   const {GpuRenderer,referenceBrushes,CanonicalBuilder,TILE}=await import('/rt/index.mjs');
   const r=await GpuRenderer.create(new OffscreenCanvas(512,512),403,279,'webgl2',
    {strokeHandoff:true,tiledPresentation:true}),b=r.backend;
   r.requestWork=()=>{};
   r.setSurfaceStack(['a','b']);
   r.setSurfaceStyles([{surfaceKey:'a',visible:true,opacity:1},{surfaceKey:'b',visible:true,opacity:.63}]);
   const frames=[];
   const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.');
   // A new unified document has no composited target. The paper outline
   // must match the generic shader for both a fitted and a rotated view.
   const original=b.liveTarget;
   b.liveTarget=null;
   for(const [zoom,angle] of [[.6,0],[1.7,.31]]){
    b.setViewTransform([512,512,512,512,403,279,zoom,angle,7,11,1,1,0,0,0,0]);
    b.drawViewport(true);
    const g=b.gl,pixels=new Uint8Array(512*512*4);
    g.bindFramebuffer(g.FRAMEBUFFER,null);
    g.readPixels(0,0,512,512,g.RGBA,g.UNSIGNED_BYTE,pixels);
    if(g.getError()||!pixels.every((v,i)=>i%4!==3||v===255))throw Error('Blank viewport missing');
    frames.push(await digest(pixels));
   }
   b.liveTarget=original;
   const check=async()=>{
    const images=[b.read('a'),b.read('b'),b.readViewport()];
    if(b.gl.getError())throw Error('Readback failed');
    const values=await Promise.all(images.map(digest));frames.push(values);
    return values;
   };
   const draw=async(id,key,brush,dy,color)=>{
    const builder=new CanonicalBuilder({...referenceBrushes[brush],color},[19,id]);
    for(let n=0;n<10;n++)builder.accept({x:n*45,y:dy+n*7,t:100+n*8,pressure:.25+n*.075,pointerType:'pen'});
    builder.finish();
    const record=builder.record();
    r.document.append(id,record.preset,record.commands,null,key);
    r.document.end(id,record.preset,key);
    await r.drain();
    if(r.errors.length||r.document.jobs.length||!b.read(key).some(x=>x))throw Error('Missing stroke');
    return check();
   };
   const move=async(id,direction,expected)=>{
    if(!await r.applyHistory([{id,direction}]))throw Error('Missing history mark');
    const actual=await check();
    if(expected&&expected.some((v,i)=>actual[i]!==v))throw Error('History changed '+id+' '+direction);
   };
   const one=await draw(1,'a',0,60,[.8,.2,.1]);
   const tiles=b.tiles.size,images=[...b.tiles.values()].reduce((n,t)=>n+t.layer.filter(Boolean).length,0);
   const first={tiles,images,bytes:images*TILE*TILE*4,history:b.imageHistory.gpuBytes};
   const two=await draw(2,'b',3,66,[.2,.1,.8]);
   await move(2,'undo',one);
   if(b.read('b').some(Boolean))throw Error('Upper layer is not transparent');
   await move(2,'redo',two);
   const three=await draw(3,'a',4,62,[.2,.5,.3]);
   await move(3,'undo',two);
   await move(3,'redo',three);
   const erased=await draw(4,'b',5,99,[.5,.3,.2]);
   await move(4,'undo',three);await move(4,'redo',erased);
   await move(4,'undo',three);await move(3,'undo',two);await move(2,'undo',one);await move(1,'undo');
   if(b.readViewport().some(Boolean)||b.tiles.size)throw Error('Old pixels survive empty undo');
   await move(1,'redo',one);
   r.destroy();
   return {first,frames};
  });
  assert.deepEqual(errors,[]);
  return result;
 }finally{await page.close();}
}
