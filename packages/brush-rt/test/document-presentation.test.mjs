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
    if(kind==='2d')return {ops:[],drawImage(img,...args){this.ops.push(['draw',img.image,...args]);},
     clearRect(...args){this.ops.push(['clear',...args]);},fillRect(...args){this.ops.push(['fill',...args]);}};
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
  assert.equal(f.elements.length,allocations+1);
  assert.equal(p.plane.canvas.width,4000);
  assert.equal(p.tiles.get('3584,3584').element.style.left,'3584px');
  const [a,b,c,d,e,g]=p.element.style.transform.slice(7,-1).split(',').map(Number);
  const point={x:a*4000+c*4000+e,y:b*4000+d*4000+g},dx=-2000,dy=2000;
  assert.ok(Math.abs(point.x-(175+zoom*(dx*Math.cos(angle)-dy*Math.sin(angle))))<1e-8);
  assert.ok(Math.abs(point.y-(305+zoom*(dx*Math.sin(angle)+dy*Math.cos(angle))))<1e-8);
  assert.deepEqual(f.kinds,['bitmaprenderer','2d']);p.destroy();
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

test('one continuous surface survives fractional zoom, gestures and partial commits',async()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,640,640);
  const view=[1300,870,1300,870,640,640,1.1133125,0,0,0,1,1,0,0,0,0];
  await p.applyCooperatively([group(0,0,512,512,1),group(512,0,128,512,2)],()=>true,true);
  p.update(view);
  const {canvas,context}=p.plane;
  assert.equal(p.groupRoot.style.display,'none');
  assert.deepEqual(context.ops,[['draw',1,0,0,512,512],['draw',2,512,0,128,512]]);
  for(let i=0;i<50;i++){
   view[7]=.013*i;view[6]+=.12;view[13]=i%2;
   p.moveView(view);p.update(view,true);
   assert.equal(p.plane.canvas,canvas);
  }
  assert.equal(context.ops.length,2);
  await p.applyCooperatively([group(512,0,128,512,3)],()=>true,true);
  p.update(view);
  assert.equal(p.plane.canvas,canvas);
  assert.deepEqual(context.ops.slice(2),[['clear',512,0,128,512],['draw',3,512,0,128,512]]);
  p.swap();p.update(view);
  assert.deepEqual(context.ops.at(-1),['draw',2,512,0,128,512]);
  for(const key of [12,14]){
   const v=view.slice();v[key]=1;p.update(v);assert.equal(p.element.style.display,'none');
   p.update(view);assert.equal(p.element.style.display,'block');assert.equal(p.plane.canvas,canvas);
  }
  p.destroy();
 }finally{f.restore();}
});

test('Undo clears missing groups; context loss and Redo rebuild the current revision',async()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,1024,512);
  p.apply([group(0,0,512,512,1)]);
  await p.applyCooperatively([group(512,0,512,512,2)],()=>true,true);
  p.update(p.view);
  const {context,canvas}=p.plane;
  p.swap();p.update(p.view);
  assert.deepEqual(context.ops.at(-1),['clear',512,0,512,512]);
  canvas.oncontextlost();assert.equal(p.groupRoot.style.display,'block');
  p.update(p.view);
  assert.equal(p.groupRoot.style.display,'none');
  assert.deepEqual(p.plane.context.ops,[['draw',1,0,0,512,512]]);
  p.swap();p.update(p.view);
  assert.deepEqual(p.plane.context.ops.at(-1),['draw',2,512,0,512,512]);
  p.destroy();
 }finally{f.restore();}
});

test('giant paper uses a bounded overview and native zoom windows even while moving',()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,8192,8192);
  p.apply([group(0,0),group(4096,4096),group(7680,7680)]);
  const v=[1280,800,1280,800,8192,8192,.08,.1,0,0,1,1,0,0,0,0];
  p.update(v);
  assert.equal(p.plane.step,2);assert.equal(p.plane.canvas.width,4096);
  v[6]=2.12;p.moveView(v);
  const z=p.plane;
  assert.equal(z.step,1);assert(z.canvas.width*z.canvas.height<4096**2);
  v[8]=80;p.moveView(v);assert.equal(p.plane,z);
  v[8]=-7900;p.moveView(v);assert.notEqual(p.plane,z);
  p.destroy();
 }finally{f.restore();}
});

test('the eraser mirror paints only supplied cells over white, leaving gaps transparent',()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,640,640,{mirror:true});
  p.apply([group(0,0,128,128,1),group(256,0,128,128,2)],'#fff');
  p.update(p.view);
  assert.deepEqual(p.plane.context.ops,[['fill',0,0,128,128],['draw',1,0,0,128,128],
    ['fill',256,0,128,128],['draw',2,256,0,128,128]]);
  p.destroy();
 }finally{f.restore();}
});

test('adding a distant stroke never resizes or resamples the old paper',()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,4000,4000);
  const view=[1280,800,1280,800,4000,4000,.16,0,0,0,1,1,0,0,0,0];
  p.update(view);assert(!p.plane);
  p.apply([group(1536,1536,512,512,1)]);p.update(view);
  const plane=p.plane;
  p.apply([group(0,0,512,512,2)]);p.update(view);
  assert.equal(p.plane,plane);
  assert.deepEqual(plane.context.ops.filter(op=>op[0]==='draw'),[
   ['draw',1,1536,1536,512,512],['draw',2,0,0,512,512]
  ]);
  p.destroy();
 }finally{f.restore();}
});

test('a full opaque colour can be installed, undone, redone and overwritten without a bitmap',async()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,512,512);
  const view=p.view;
  await p.applyCooperatively([group(0,0,512,512,'ink')],()=>true,false);
  p.update(view);
  const flat='rgb(17,34,51)';
  await p.applyCooperatively([{key:'0,0',x:0,y:0,w:512,h:512,flat}],()=>true,true);
  p.update(view);
  const ctx=p.plane.context;
  assert.deepEqual(ctx.ops.at(-1),['fill',0,0,512,512]);
  assert.equal(ctx.fillStyle,flat);
  p.swap();p.update(view);
  assert.deepEqual(ctx.ops.at(-1),['draw','ink',0,0,512,512]);
  p.swap();p.update(view);
  assert.equal(ctx.ops.at(-1)[0],'fill');
  p.apply([group(0,0,512,512,'eraser')]);p.update(view);
  assert.equal(p.tiles.get('0,0').element.style.background,'transparent');
  assert.deepEqual(ctx.ops.at(-1),['draw','eraser',0,0,512,512]);
  p.destroy();
 }finally{f.restore();}
});

test('compact paper filters one native patch and swaps it only on the authorized edge',async()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,3000,3000,{compact:true});
  const update=value=>p.applyCooperatively([group(1024,1536,512,512,value),group(1536,1536,512,512,value+1)],()=>true,true);
  await update(1);p.update(p.view);
  assert.equal(p.plane.x,960);assert.equal(p.plane.y,1472);
  assert.deepEqual(p.plane.context.ops,[['draw',1,64,64,512,512],['draw',2,576,64,512,512]]);
  await update(3);p.update(p.view);
  const after=p.plane;
  p.swap();p.update(p.view);
  const before=p.plane;
  assert.notEqual(after,before);
  assert.equal(before.context.ops[0][1],1);
  for(let i=0;i<6;i++){
   p.swap();p.update(p.view);
   assert.equal(p.plane,i%2?before:after);
   assert.equal(p.plane.canvas.style.opacity,'1');
   assert.equal(p.alternate.canvas.style.opacity,'0');
   assert.equal(p.alternate,before===p.plane?after:before);
  }
  assert.equal(before.context.ops.length,2);
  // A subsequent edit cannot show any part of the parked image.
  await update(5);p.update(p.view);assert(!p.alternate);
  assert.equal(after.canvas.width,1);
  const nearest=p.view.slice();nearest[13]=1;
  p.update(nearest);
  assert.equal(p.plane.canvas.width,3000);assert.equal(p.plane.x,0);
  p.swap();p.update(nearest);assert(!p.alternate);
  assert.equal(p.plane.canvas.width,3000);
  p.update(p.view);
  assert.equal(p.plane.x,960);assert.equal(p.plane.canvas.width,1152);
  p.destroy();
 }finally{f.restore();}
});

test('a broad flat change keeps small details and never colours an uncovered paper edge',async()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,3000,3000,{compact:true});
  const fill=(flat,id)=>{
   const groups=[];
   for(let y=0;y<3000;y+=512)for(let x=0;x<3000;x+=512){
    const w=Math.min(512,3000-x),h=Math.min(512,3000-y);
    groups.push(x===1024&&y===1024?group(x,y,w,h,id):{key:x+','+y,x,y,w,h,flat});
   }
   return groups;
  };
  const first='rgb(13,22,31)',next='rgb(143,5,9)';
  await p.applyCooperatively(fill(first,1).slice(0,-1),()=>true);p.update(p.view);
  assert.equal(p.element.style.background,'#fff');
  await p.applyCooperatively(fill(first,1),()=>true);p.update(p.view);
  assert.equal(p.plane.canvas.width,640);
  assert.equal(p.element.style.background,first);
  await p.applyCooperatively(fill(next,2),()=>true,true);p.update(p.view);
  assert.equal(p.prior.size,36);assert.equal(p.element.style.background,next);
  p.swap();p.update(p.view);assert.equal(p.element.style.background,first);
  p.swap();p.update(p.view);assert.equal(p.element.style.background,next);
  p.alternate.canvas.oncontextlost();
  p.swap();p.update(p.view);assert.equal(p.element.style.background,first);
  assert.equal(p.plane.context.ops.find(op=>op[0]==='draw')[1],1);
  p.destroy();
 }finally{f.restore();}
});

test('large recolours retain flat descriptors, replace exact details and resume a local edit',async()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,3072,3072);
  const frame=(flat,n)=>Array.from({length:36},(_,i)=>{
   const x=i%6*512,y=Math.floor(i/6)*512;
   return i===n?group(x,y,512,512,'detail'+i):{key:x+','+y,x,y,w:512,h:512,flat};
  });
  await p.applyCooperatively(frame('rgb(35,50,70)',1),()=>true,false);
  p.update(p.view);
  await p.applyCooperatively(frame('rgb(202,50,71)',7),()=>true,true);
  p.update(p.view);
  expectGroups(7);p.swap();p.update(p.view);expectGroups(1);p.swap();p.update(p.view);expectGroups(7);
  function expectGroups(index){
   assert.equal(p.prior.size,36);
   assert.equal([...p.tiles.values()].filter(g=>g.context).length,1);
   assert.ok(p.tiles.get(index%6*512+','+Math.floor(index/6)*512).context);
  }
  p.apply([group(0,0,512,512,'stroke')]);p.update(p.view);
  assert.equal(p.tiles.get('0,0').element.style.background,'transparent');
  p.destroy();
 }finally{f.restore();}
});

test('authorized dense reversals exchange native paper and groups, then retire the other side on paint',async()=>{
 const f=fixture();try{
  const side=3000,p=new DocumentPresentation(f.source,side,side,{compact:true});
  const sheet=id=>{
   const updates=[];
   for(let y=0;y<side;y+=512)for(let x=0;x<side;x+=512)
    updates.push(group(x,y,Math.min(side-x,512),Math.min(side-y,512),id));
   return updates;
  };
  await p.applyCooperatively(sheet('before'),()=>true);
  p.update(p.view);
  const first=p.plane;
  await p.applyCooperatively(sheet('after'),()=>true,true,true);
  p.update(p.view);
  const second=p.plane,allocations=f.elements.length;
  assert.notEqual(first,second);
  assert.equal(first.canvas.style.opacity,'0');
  assert.equal(p.prior.size,36);
  const ops=first.context.ops.length+second.context.ops.length;
  for(let i=0;i<6;i++){
   p.swap();p.update(p.view);
   assert.equal(p.plane,i%2?second:first);
   assert.equal(p.plane.canvas.style.opacity,'1');
   assert.equal(p.alternate.canvas.style.opacity,'0');
   assert.equal(p.tiles.get('2560,2560').element.image,i%2?'after':'before');
  }
  assert.equal(first.context.ops.length+second.context.ops.length,ops);
  assert.equal(f.elements.length,allocations);
  await p.applyCooperatively([group(0,0,512,512,'stroke')],()=>true);
  p.update(p.view);
  assert.equal(p.prior,null);
  assert.equal(p.alternate,null);
  assert.equal(first.canvas.width,1);
  assert.equal(p.tiles.get('0,0').element.image,'stroke');
  assert.equal(p.tiles.get('2560,2560').element.image,'after');
  p.destroy();
 }finally{f.restore();}
});

test('releasing idle dense history does not disturb the displayed image or future navigation',async()=>{
 const f=fixture();try{
  const p=new DocumentPresentation(f.source,2048,2048,{compact:true});
  const sheet=id=>[group(0,0,512,512,id),group(1536,1536,512,512,id)];
  await p.applyCooperatively(sheet(1),()=>true);p.update(p.view);
  const old=p.plane;
  await p.applyCooperatively(sheet(2),()=>true,true,true);p.update(p.view);
  const active=p.plane;
  p.retirePaper();p.retirePaper();
  assert.equal(p.prior,null);assert.equal(p.alternate,null);
  assert.equal(old.canvas.width,1);
  assert.equal(p.plane,active);assert.equal(p.plane.canvas.width,2048);
  assert.throws(()=>p.swap(),/Missing display revision/);
  assert.equal(p.tiles.get('0,0').element.image,2);
  await p.applyCooperatively(sheet(1),()=>true,true,true);p.update(p.view);
  assert.equal(p.tiles.get('1536,1536').element.image,1);
  p.swap();p.update(p.view);
  assert.equal(p.tiles.get('1536,1536').element.image,2);
  p.destroy();
 }finally{f.restore();}
});
