// Optional paired measurement. No app data is injected, no thresholds or synthetic delays in timings.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const base=new URL(process.argv[2]);base.search='?perf=1&diagnostics=1';base.hash='home';
const size=Number(process.argv[3]||1200),layers=Number(process.argv[4]||13);
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
 args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce',locale:'ja-JP'});
 const errors=[];
 p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(60000);
 await p.goto(base.href);await p.waitForSelector('#ihStart');
 const click=id=>p.locator('#'+id).evaluate(b=>{if(b.disabled)throw Error(b.id+' is disabled');b.click();});
 await click('ihStart');
 for(const k of ['Width','Height'])await p.locator('#ihNew'+k).evaluate((e,size)=>{
   e.value=String(size);e.dispatchEvent(new Event('input',{bubbles:true}));
 },size);
 await click('ihTransparent');await click('ihNewCreate');
 await p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&document.querySelector('#canvas').dataset.backend==='WebGL2');
 const canvas=p.locator('#canvas'),box=await canvas.boundingBox(),x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
 await p.evaluate(()=>{
   performance.mark('illustro-profile');
   for(const kind of ['click','pointerdown','pointerup'])document.addEventListener(kind,()=>{
     const m=window.measureEdit;
     if(m&&m[kind]===undefined)m[kind]=performance.now();
   },true);
 });
 const edit=async(fn,event='click')=>{
   await p.evaluate(()=>{window.measureEdit={old:document.querySelector('#canvas').dataset.revisionId};});
   await fn();
   const dt=await p.evaluate(event=>new Promise((resolve,reject)=>{
     const m=window.measureEdit,el=document.querySelector('#canvas');
     if(!m[event])return reject(Error('Missing '+event));
     const read=()=>{
       if(performance.now()-m[event]>45000)return reject(Error('Edit timeout '+document.getElementById('status').innerText));
       if(el.dataset.revisionId!==m.old&&el.dataset.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy()){
         window.measureEdit=null;resolve(Math.round(performance.now()-m[event]));
       }else requestAnimationFrame(read);
     };
     read();
   }),event);
   return dt;
 };
 const line=async()=>{await p.mouse.move(x-48,y);await p.mouse.down();await p.mouse.move(x+48,y,{steps:6});await p.mouse.up();};
 const ink=await edit(line,'pointerup');
 await click('studioLayerTarget');
 for(let k=1;k<layers;k++)await edit(()=>click('addLayerPage'));
 const stats=await p.evaluate(async()=>{
   const list=document.getElementById('layerPageList'),start=[...list.querySelectorAll('.layer-row')];
   let created=0;
   const observer=new MutationObserver(records=>{for(const r of records)created+=r.addedNodes.length;});
   observer.observe(list,{childList:true,subtree:true});
   const duration=[];
   for(let i=0;i<10;i++){
     await new Promise(requestAnimationFrame);
     const rows=list.querySelectorAll('.layer-row'),row=rows[i%2?0:1];
     const t=performance.now();row.click();duration.push(+(performance.now()-t).toFixed(1));
     if(document.getElementById('canvas').dataset.selectedLayerId!==row.dataset.layerId)throw Error('Layer not selected');
   }
   observer.disconnect();
   return {created,retained:start.filter(r=>r.isConnected).length,duration,rows:start.length};
 });
 assert.equal(stats.rows,layers);
 await click('paint');const next=await edit(line,'pointerup');
 // Keep verification readback outside reported timings. These checks suit
 // the two opaque automatic recolours in this scenario, not general layers.
 const verify=async color=>{
   if(process.env.CHECK_PIXELS!=='1'||!color)return;
   const result=await p.evaluate(async()=>{
     const {controller,renderer}=window.__illustroPerformance.probe();
     const id=controller.selectedLayer.id;
     const stored=controller.document.readBaseRasterPixels(id);
     const layer=await renderer.read(controller.selectedLayer.surface.descriptor.surfaceId);
     const display=await renderer.call('readViewport');
     const plane=renderer.documentPresentation.plane;
     const w=controller.document.root.width;
     for(const [sx,sy] of [[0,0],[w-5,w-5],[Math.floor(w/2)-2,Math.floor(w/2)-2]]){
       const sample=await renderer.call('pixelArea',{x:sx,y:sy,width:5,height:5,surfaceKey:null});
       const point=await renderer.call('pixel',{x:sx,y:sy,surfaceKey:null});
       for(let j=0;j<5;j++)for(let k=0;k<20;k++){
         const value=stored[((sy+j)*w+sx)*4+k];
         if(sample[j*20+k]!==value||!j&&k<4&&point[k]!==value)throw Error('Eyedropper mismatch at '+[sx,sy]);
       }
     }
     const paper=plane?.step===1?plane.context.getImageData(0,0,plane.canvas.width,plane.canvas.height).data:null;
     const background=plane?.color?.startsWith('rgb(')?[...plane.color.match(/\d+/g).map(Number),255]:[255,255,255,255];
     const rgb=[...stored.subarray(0,3)];
     let opaque=0,detail=0;
     for(let i=0;i<stored.length;i+=4){
       if(stored[i+3]!==255)continue;
       opaque++;
       if(stored[i]!==rgb[0]||stored[i+1]!==rgb[1]||stored[i+2]!==rgb[2])detail++;
       const x=paper?(i/4)%w-plane.x:0,y=paper?Math.floor(i/4/w)-plane.y:0;
       const at=paper&&x>=0&&y>=0&&x<plane.canvas.width&&y<plane.canvas.height?(y*plane.canvas.width+x)*4:-1;
       for(let k=i;k<i+4;k++){
         const shown=at>=0?paper[at+k-i]:background[k-i];
         if(layer[k]!==stored[k]||display[k]!==stored[k]||paper&&shown!==stored[k])
           throw Error('Layer, composite or displayed colour mismatch at channel '+k);
       }
     }
     return {rgb,opaque,detail};
   });
   assert.deepEqual(result.rgb,color.slice(1).match(/../g).map(v=>parseInt(v,16)));
   assert.ok(result.opaque>size*size*0.9&&result.detail>0,'Missing solid region or line detail');
 };
 // Optional paired test for the ordinary retained-paper view. An accepted
 // receipt is the completed installation. The next rAF is a separate
 // observable browser milestone, not a physical display timestamp.
 const timed=process.env.HISTORY_TIMINGS==='1';
 if(timed)await p.evaluate(()=>{
   const {renderer:r}=window.__illustroPerformance.probe();
   const now=()=>performance.now(),details=window.reactions=[];
   let start,current;
   const at=(k)=>{if(current)current[k]=+(now()-start).toFixed(2)};
   document.addEventListener('click',e=>{
    if(!['undo','redo'].includes(e.target.id))return;
    start=now();current={direction:e.target.id};details.push(current);
   },true);
   const saved=r.call.bind(r);
   r.call=async function(method,...args){
    if(method!=='navigate'&&method!=='restore')return saved(method,...args);
    at('sent');const state=await saved(method,...args);at('returned');return state;
   };
   const send=r.acknowledgePicture.bind(r);
   r.acknowledgePicture=(data)=>{
    if(data.accepted&&current&&!current.installed){
      at('installed');const measurement=current,origin=start;
      requestAnimationFrame(()=>measurement.raf=+(performance.now()-origin).toFixed(2));
    }
    return send(data);
   };
   const swap=r.documentPresentation.swap.bind(r.documentPresentation);
   r.documentPresentation.swap=()=>{at('swap');return swap();};
   const picture=r.picture.bind(r);
   r.picture=m=>{at('picture');return picture(m);};
   new MutationObserver(()=>{if(current&&document.querySelector('#canvas').dataset.historyBusy==='false'&&!current.idle)at('idle')}).observe(document.querySelector('#canvas'),{attributes:true,attributeFilter:['data-history-busy']});
 });
 const installed=()=>p.waitForFunction(()=>window.reactions.at(-1).installed!==undefined);
 const batch=async(n,colors=[])=>{
   const undo=[],redo=[],head=await canvas.getAttribute('data-revision-id');
   for(let i=0;i<n;i++){
     undo.push(await edit(()=>click('undo')));if(timed)await installed();await verify(colors[0]);
     redo.push(await edit(()=>click('redo')));if(timed)await installed();await verify(colors[1]);
     assert.equal(await canvas.getAttribute('data-revision-id'),head);
   }
   return {undo,redo};
 };
 const brush=await batch(timed?12:3);
 if(timed)console.log(JSON.stringify(await p.evaluate(()=>({
   reactions:window.reactions,metrics:window.__illustroPerformance.probe().renderer.performanceSummary().publication,
 }))));
 console.log(JSON.stringify({size,layers,ink,next,stats,brush}));
 await click('smartFill');
 const fill=await edit(()=>p.mouse.click(x+100,y+120),'pointerdown');
 const repeat=[],colors=process.env.REPEAT_FILL==='1'?['#C3747E','#306A96']:[];
 for(const color of colors){
   if(!await p.isVisible('#colorHex'))await click('studioColor');
   if(await p.isVisible('#quickColorPanel'))await click('quickColorPanel');
   await p.fill('#colorHex',color);await p.locator('#colorHex').press('Enter');await p.locator('#colorHex').blur();
   repeat.push(await edit(()=>p.mouse.click(x+100,y+120),'pointerdown'));
   await verify(color);
 }
 const paint=await batch(timed?4:2,colors);
 if(timed)console.log(JSON.stringify(await p.evaluate(async()=>{
   await new Promise(requestAnimationFrame);
   const {renderer}=window.__illustroPerformance.probe(),page=renderer.documentPresentation?.plane;
   return {paper:page&&[page.canvas.width,page.canvas.height],metrics:renderer.performanceSummary().publication,reactions:window.reactions.slice(24)};
 })));
 if(process.env.CHECK_PIXELS==='1'&&colors.length){
   // Leave the covered window, then reverse the new ink and check the
   // original full-size colours again, including both outermost corners.
   await click('paint');
   const head=await canvas.getAttribute('data-revision-id');
   await edit(async()=>{
     await p.mouse.move(x-177,y-187);await p.mouse.down();
     await p.mouse.move(x-146,y-138,{steps:7});await p.mouse.up();
   },'pointerup');
   const check=()=>p.evaluate(async()=>{
     const {controller,renderer}=window.__illustroPerformance.probe();
     const layer=await renderer.read(controller.selectedLayer.surface.descriptor.surfaceId);
     const screen=await renderer.call('readViewport');
     for(let i=0;i<layer.length;i++)if(layer[i]!==screen[i])throw Error('After stroke: composite mismatch at '+i);
   });
   await check();
   await edit(()=>click('undo'));assert.equal(await canvas.getAttribute('data-revision-id'),head);
   await verify(colors[1]);
   await edit(()=>click('redo'));await check();
 }
 const measures=await p.evaluate(()=>performance.getEntriesByType('measure').map(e=>[e.name,Math.round(e.duration)]).slice(-14));
 console.log(JSON.stringify({fill,repeat,paint,measures,errors}));assert.deepEqual(errors,[]);
}finally{await browser.close();}
