import test from 'node:test';
import assert from 'node:assert/strict';
import {DocumentPresentation} from '../dist/rt/document-presentation.mjs';
import {DrawingHost} from '../dist/rt/drawing-host.mjs';

function fixture(){
 const kinds=[],elements=[],previous=globalThis.document;
 globalThis.document={createElement:tag=>{
  const e={tag,style:{setProperty(name,value){this[name]=value;}},children:[],setAttribute(){},append(child){child.parent=this;this.children.push(child);},
   replaceWith(child){this.parent.children[this.parent.children.indexOf(this)]=child;child.parent=this.parent;this.parent=null;},
   remove(){if(this.parent)this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null;this.removed=true;},
   getContext(kind){kinds.push(kind);
    return {transferFromImageBitmap(bitmap){e.image=bitmap.id;}};}};
  elements.push(e);return e;
 }};
 const source={offsetLeft:0,offsetTop:0,before(e){this.scene=e;}};
 return {source,kinds,elements,restore(){if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}};
}
const group=(x,y,w=512,h=512,id=0)=>({key:x+','+y,x,y,w,h,bitmap:{id,width:w,height:h}});

test('many updates replace one retained 512px display group without new DOM elements',()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,4000,4000);
  for(let i=0;i<100;i++)p.apply([group(0,0,512,512,i)]);
  assert.equal(p.tiles.size,1);
  assert.equal(p.bytes,512*512*4);
  assert.equal(f.elements.length,3);
  assert.equal(p.tiles.get('0,0').element.image,99);
  assert.deepEqual(f.kinds,['bitmaprenderer']);
  p.destroy();assert.equal(p.bytes,0);assert.ok(f.source.scene.removed);
 }finally{f.restore();}
});

test('4000px retained paper has at most 64 display canvases, not 1024 tile canvases',()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,4000,4000),updates=[];
  for(let y=0;y<4000;y+=512)for(let x=0;x<4000;x+=512)
   updates.push(group(x,y,Math.min(512,4000-x),Math.min(512,4000-y),x+y));
  p.apply(updates);
  assert.equal(p.tiles.size,64);assert.equal(f.elements.length,66);
  assert.equal(p.bytes,4000*4000*4);
  assert.deepEqual(new Set(f.kinds),new Set(['bitmaprenderer']));
  p.destroy();
 }finally{f.restore();}
});

test('newly revealed bottom-right group keeps one parent transform',()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,4000,4000);
  p.apply([group(3584,3584,416,416,1)]);
  const allocations=f.elements.length,zoom=.065,angle=.2;
  const view=[668,1220,334,610,4000,4000,zoom,angle,8,0,-1,1,0,0,0,0];
  p.update(view);
  assert.equal(f.elements.length,allocations);
  assert.equal(p.tiles.get('3584,3584').element.style.left,'3584px');
  const [a,b,c,d,e,g]=p.element.style.transform.slice(7,-1).split(',').map(Number);
  const point={x:a*4000+c*4000+e,y:b*4000+d*4000+g},dx=-2000,dy=2000;
  assert.ok(Math.abs(point.x-(175+zoom*(dx*Math.cos(angle)-dy*Math.sin(angle))))<1e-8);
  assert.ok(Math.abs(point.y-(305+zoom*(dx*Math.sin(angle)+dy*Math.cos(angle))))<1e-8);
  assert.deepEqual(f.kinds,['bitmaprenderer']);p.destroy();
 }finally{f.restore();}
});

// The old exact image remains visible behind its still-present CPU stroke.
// Committing a covered stroke must NOT flash to a different document background.
test('a covered stroke never hides the precise background before GPU replacement',()=>{
 const layer={element:{removed:false,remove(){this.removed=true;}}};
 const view=[668,1220,334,610,4000,4000,1,0,0,0,1,1,0,0,0,0];
 const host={backend:{viewTransform:view},canvas:{style:{}},presentationVersion:6,documentVersion:7,
  uncoveredVersion:0,pendingRetirements:new Map([[42,7]]),layers:new Map([[42,layer]])};
 DrawingHost.prototype.syncVisibility.call(host);assert.equal(host.canvas.style.opacity,'1');
 DrawingHost.prototype.retireOverlays.call(host,6);assert.equal(layer.element.removed,false);
 DrawingHost.prototype.retireOverlays.call(host,7);assert.equal(layer.element.removed,true);
 assert.equal(host.layers.size,0);
 host.uncoveredVersion=8;DrawingHost.prototype.syncVisibility.call(host);assert.equal(host.canvas.style.opacity,'0');
 host.presentationVersion=8;DrawingHost.prototype.syncVisibility.call(host);assert.equal(host.canvas.style.opacity,'1');
});

test('history swaps exactly the previous display groups including absent edge groups',async()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,513,256);
  p.apply([group(0,0,512,256,'first')]);
  const original=p.tiles.get('0,0').element;
  assert.ok(await p.applyCooperatively([group(0,0,512,256,'changed'),group(512,0,1,256,'edge')],()=>true,true));
  const painted=p.tiles.get('0,0').element;
  assert.equal(p.bytes,513*256*4);
  for(let i=0;i<3;i++){
   assert.ok(p.swap());
   assert.equal(p.tiles.get('0,0').element,original);
   assert.equal(p.tiles.size,1);
   assert.equal(p.groupRoot.children.length,1);
   assert.equal(p.bytes,512*256*4);
   assert.ok(p.swap());
   assert.equal(p.tiles.get('0,0').element,painted);
   assert.equal(p.groupRoot.children.length,2);
  }
  await p.applyCooperatively([group(0,0,512,256,'new')],()=>true,false);
  assert.equal(p.prior,null);
  assert.throws(()=>p.swap(),/Missing display revision/);
  p.destroy();
 }finally{f.restore();}
});

test('only unrotated retained groups combine edge coverage in isolation from paper and live strokes',async()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,640,640);
  const view=[1300,870,1300,870,640,640,1.1133125,0,0,0,1,1,0,0,0,0];
  p.apply([group(0,0)]);
  p.update(view);assert.equal(p.joined,false);
  await p.applyCooperatively([group(0,0),group(512,0,128)],()=>true,true);
  p.update(view);
  assert.equal(p.groupRoot.parent,p.element);
  assert.equal(p.groupRoot.style.isolation,'isolate');
  assert.equal(p.groupRoot.style['--illustro-tile-blend'],'plus-lighter');
  assert.equal(p.groupRoot.children.length,2);
  for(const child of p.groupRoot.children)assert.match(child.style.mixBlendMode,/--illustro-tile-blend/);
  p.update(view,true);assert.equal(p.joined,false);
  for(const i of [7,12,13,14]){
   const changed=view.slice();changed[i]=.7;
   p.update(view);assert.equal(p.joined,true);
   p.update(changed);assert.equal(p.joined,false);
   assert.equal(p.groupRoot.style['--illustro-tile-blend'],'normal');
  }
  const m=new DocumentPresentation(f.source,640,640,{mirror:true});
  m.apply([group(0,0,128,128),group(128,0,128,128)]);
  m.update(view);assert.equal(m.joined,false);assert.equal(m.groupRoot,m.element);
  m.destroy();p.destroy();
 }finally{f.restore();}
});

test('settled detail keeps tiles available and rejects late work, revision and gesture replies',()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,4000,4000);
  const view=[1280,800,1280,800,4000,4000,12.6,.6,0,0,1,1,0,0,0,0];
  const state={workNumber:3,version:7,epoch:2,send(){}};
  p.detailSource=()=>state;
  p.apply([group(1536,1536),group(2048,1536)]);
  p.update(view);
  const {request,w,h}=p.detail;
  assert(w*h<512*512);
  let discarded=0;
  const bitmap={id:6,width:w,height:h,close(){discarded++;}};
  const reply={...state,request,bitmap};
  for(const key of ['version','epoch','workNumber','request'])p.acceptDetail({...reply,[key]:0});
  assert.equal(discarded,4);
  assert.notEqual(p.groupRoot.style.visibility,'hidden');
  p.acceptDetail(reply);
  assert.equal(p.groupRoot.style.visibility,'hidden');
  const previous=p.detail.canvas;
  assert.equal(previous.image,6);
  const crop=p.currentCrop();
  assert.equal(crop.request,request);
  for(let i=0;i<12;i++){
   state.version++;
   p.refreshCrop({...bitmap,id:i},request,state.epoch,state.version);
   p.update(view);
   assert.equal(p.detail.canvas,previous);
   assert.equal(previous.image,i);
   assert.equal(p.groupRoot.style.visibility,'hidden');
  }
  p.refreshCrop({...bitmap,close(){}},request-1,state.epoch,state.version);
  assert.equal(previous.image,11);
  state.version++;
  p.update(view);
  assert(previous.removed);
  assert.equal(p.groupRoot.style.visibility,'');
  assert.equal(p.tiles.size,2);
  const next={...state,request:p.detail.request,bitmap};
  p.update(view,true);
  p.acceptDetail(next);
  assert.equal(discarded,5);
  assert.equal(p.detail,null);
  // The entire large document is visible. Keep the retained path.
  view[6]=.1;p.update(view);assert.equal(p.detail,null);
  p.destroy();
 }finally{f.restore();}
});
