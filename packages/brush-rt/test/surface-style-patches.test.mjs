import test from 'node:test';
import assert from 'node:assert/strict';
import {DrawingHost} from '../dist/rt/drawing-host.mjs';
import {GpuRenderer} from '../dist/rt/renderer.mjs';

function worker(){
 const backend={width:3000,height:3000,sparsePreview:true,surfaceStyles:new Map(),dirtyConfirmed:new Set(),
  previews:new Map(),tiles:new Map(['a','b','c','d'].map((surfaceKey,i)=>[surfaceKey,{surfaceKey,key:i+',0'}]))};
 const renderer=Object.create(GpuRenderer.prototype);
 return Object.assign(renderer,{backend,requestWork(){}});
}
const mask=value=>({enabled:true,shape:'pixels',tiles:{'0,0':value},density:1,x:0,y:0,scaleX:1,scaleY:1,inverted:false});
const style=surfaceKey=>({surfaceKey,visible:true,opacity:1});
const blend={mode:'multiply',space:'encoded',seed:2,effect:{enabled:true,brightness:0,saturation:1,contrast:1,invert:false,mask:mask('55')}};

test('a settled native paper requires the same style, picture and document epoch',async()=>{
 const host=Object.assign(Object.create(DrawingHost.prototype),{
  epoch:2,sequence:5,documentVersion:5,sentStyles:[style('A')],
  call:async()=>({}),update(){}
 });
 assert.equal(host.paperConfirmed,false);
 await host.drain(false);
 assert.equal(host.paperConfirmed,true);
 host.documentVersion=4;assert.equal(host.paperConfirmed,false);
 host.documentVersion=5;host.sequence++;
 assert.equal(host.paperConfirmed,false);
 host.documentVersion++;
 await host.drain(false);assert.equal(host.paperConfirmed,true);
 host.epoch++;assert.equal(host.paperConfirmed,false);
 const pending=host.drain(false);
 host.sentStyles=[style('B')];
 await pending;
 assert.equal(host.paperConfirmed,false);
});

test('ordered worker deltas preserve complete style state, dirty tiles and retained snapshots',()=>{
 const host=Object.create(DrawingHost.prototype),actual=worker(),full=worker();
 let packet;
 host.send=(method,msg)=>{
  if(method==='stack')actual.backend.surfaceStack=msg;
  if(method!=='styles')return;
  packet=structuredClone(msg);
  actual.setSurfaceStyles(packet);
 };
 const apply=styles=>{
  packet=null;
  for(const r of [actual,full])r.backend.dirtyConfirmed.clear();
  host.setSurfaceStack(styles.map(s=>s.surfaceKey));host.setSurfaceStyles(styles);
  full.setSurfaceStyles(structuredClone(styles));
  const normalize=backend=>[...backend.surfaceStyles].map(([k,s])=>[k,{...s,blend:s.blend??null}]).sort(([a],[b])=>a.localeCompare(b));
  assert.deepEqual([...actual.backend.surfaceStyles.keys()],[...full.backend.surfaceStyles.keys()]);
  assert.deepEqual(normalize(actual.backend),normalize(full.backend));
  assert.deepEqual(actual.backend.dirtyConfirmed,full.backend.dirtyConfirmed);
  assert.equal(actual.backend.paperOpacity,full.backend.paperOpacity);
  assert.equal(actual.backend.hasIsolation,full.backend.hasIsolation);
 };
 const a={...style('a'),mask:mask('7f'),blend},b={...style('b'),clipKey:'a'},c=style('c');
 apply([a,b,c]);assert.ok(Array.isArray(packet));
 const first=actual.backend.surfaceStyles;
 apply([a,b,c]);assert.equal(packet,null);
 apply([b,c,a]);assert.equal(packet,null);
 const faded={...a,opacity:.4};
 apply([b,c,faded]);
 assert.equal(packet.patches.length,1);
 assert.ok(!('mask' in packet.patches[0])&&!('blend' in packet.patches[0]));
 assert.equal(first.get('a').opacity,1);
 assert.equal(first.get('a').mask,actual.backend.surfaceStyles.get('a').mask);
 assert.equal(first.get('a').blend,actual.backend.surfaceStyles.get('a').blend);
 const mode={...faded,blend:{...blend,mode:'screen',effect:{...blend.effect,brightness:.1}}};
 apply([b,c,mode]);
 assert.equal(packet.patches[0].reuseEffectMask,true);
 assert.equal(packet.patches[0].blend.effect.mask,null);
 assert.equal(first.get('a').blend.effect.mask,actual.backend.surfaceStyles.get('a').blend.effect.mask);
 const painted={...mode,blend:{...mode.blend,effect:{...mode.blend.effect,mask:mask('aa')}}};
 apply([b,c,painted]);assert.equal(packet.patches[0].blend.effect.mask.tiles['0,0'],'aa');
 apply([b,c,{...painted,mask:mask('ff')}]);
 apply([{...style('a'),visible:false},{...style('b'),isolation:['x']},{...c,white:true}]);
 apply([a,b,c]);
 apply([a,style('d'),c]);assert.ok(Array.isArray(packet));
 apply([a,c]);assert.ok(Array.isArray(packet));
 apply([a,b,c]);assert.ok(Array.isArray(packet));
});

test('a malformed style delta cannot partially mutate the preceding snapshot',()=>{
 const r=worker();
 r.setSurfaceStyles([style('a'),style('b')]);
 const first=r.backend.surfaceStyles;
 for(const patch of [
  {length:1,patches:[style('a')]},
  {length:2,order:['c','a'],patches:[style('a')]},
  {length:2,patches:[style('a'),style('c')]},
  {length:2,patches:[style('b'),style('b')]},
  {length:2,patches:[{...style('b'),blend,reuseEffectMask:true}]}
 ]){
  assert.throws(()=>r.setSurfaceStyles(patch));
  assert.equal(r.backend.surfaceStyles,first);
 }
});
