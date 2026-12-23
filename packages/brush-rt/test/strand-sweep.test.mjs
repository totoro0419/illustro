import test from 'node:test';
import assert from 'node:assert/strict';
import {createPreset} from '../../../prototypes/brush-rt/dist/rt/foundation.mjs';
import {CanonicalBuilder,cpuReference,validateRecord,TILE} from '../../../prototypes/brush-rt/dist/rt/model.mjs';

const makeBundle=()=>createPreset('bundle','Hair',{
 renderer:'stamp',studio:{mode:'bundle',strands:8,strandModel:'continuous'},
 tip:{hardness:.46},size:22,stabilization:{constant:0},
 dynamics:[{source:'pressure',target:'size',mode:'multiply',min:.065,max:1,curve:[[0,0],[.2,.11],[.5,.49],[.8,.9],[1,1]]}],
 taper:{size:{
  start:{mode:'ramp',unit:'distance',length:12,minimum:.22},
  end:{mode:'release',unit:'distance',length:38,minimum:.04}
 }}
});
const sample=(x,y,t,pressure=1)=>({x,y,t,pressure,pointerType:'pen'});

test('bundle strands remain connected across turns, reversals and the changing preview tail',()=>{
 const p=makeBundle(),b=new CanonicalBuilder(p),stable=[];
 for(const [i,[x,y]] of [[30,10],[30,80],[70,135],[145,120],[215,100],[145,120],[85,220]].entries()){
  b.accept(sample(x,y,8*i));stable.push(...b.ready());
 }
 assert.ok(stable.length>0);
 const pending=b.pendingTail();assert.deepEqual(b.finish(),pending);
 const record=b.record(),commands=record.commands;
 assert.deepEqual([...stable,...pending].map(c=>Array.from(c)),commands);
 for(let i=8;i<commands.length;i++){
  const c=commands[i],prev=commands[i-8];
  assert.equal(c[19],2);
  assert.deepEqual(c.slice(16,19),[prev[0],prev[1],prev[2]/2]);
 }
 const span=i=>Math.hypot(commands[i][0]-commands[i+7][0],commands[i][1]-commands[i+7][1]);
 assert.ok(span(commands.length-8)<span(32)*.06);
 assert.equal(commands[0][1],commands[7][1],'first contact follows the first real direction');
 assert.deepEqual(validateRecord(JSON.parse(JSON.stringify(record))),record);
});

test('light bundle marks survive while full pressure resolves distinct strands',()=>{
 const widths=[];
 for(const pressure of [.15,.5,1]){
  const b=new CanonicalBuilder(makeBundle());
  b.accept(sample(2,20,0,pressure));b.accept(sample(162,20,80,pressure));b.finish();
  const record=b.record(),pixels=cpuReference(record,166,40);
  assert.equal(record.raw.length,2);
  assert.ok(record.commands.length<=21*8);
  const column=x=>Array.from({length:40},(_,y)=>pixels[(166*y+x)*4+3]);
  for(let x=4;x<159;x++)assert.ok(column(x).some(Boolean));
  const body=column(73);
  widths.push(body.filter(Boolean).length);
  if(pressure===1)assert.ok(body.filter((n,i)=>n>32&&n>body[i-1]&&n>=body[i+1]).length>=5);
 }
 assert.ok(widths[0]<widths[1]&&widths[1]<widths[2]);
});

test('unversioned bundles retain the stamp path on replay',()=>{
 const p=makeBundle();delete p.studio.strandModel;
 const b=new CanonicalBuilder(p);b.accept(sample(3,5,0));b.accept(sample(37,30,6));b.finish();
 const record=b.record();
 assert.ok(record.commands.every(c=>c[19]===0));
 assert.deepEqual(validateRecord(record),record);
});

test('CPU tile previews reuse coverage and match canonical pixels with a soft selection',()=>{
 const p=makeBundle();p.opacity=.55;
 const builder=new CanonicalBuilder(p),tiles=new Map(),width=TILE*2,height=TILE;
 const mask=Uint8Array.from({length:TILE*TILE},(_,i)=>i%TILE>30?127:0);
 function update(finalized){
  for(const [key,render] of builder.previewTiles(width,height,finalized)){
   if(render)tiles.set(key,render(new Uint8ClampedArray(TILE*TILE*4),mask));
   else tiles.delete(key);
  }
 }
 for(let i=0;i<35;i++){
  builder.accept(sample(22+i*6,64+20*Math.sin(i*.25),i*8,.65));
  if(i%7===0)update();
 }
 update();
 const preview=new Map(tiles);update(builder.finish());
 const record=builder.record();
 assert.equal(tiles.size,2);
 for(const [key,pixels] of tiles){
  const [x,y]=key.split(',').map(i=>Number(i)*TILE);
  assert.deepEqual(preview.get(key),pixels);
  assert.deepEqual(pixels,cpuReference(record,TILE,TILE,undefined,mask,x,y));
 }
});

test('bundle batches preserve every segment, float coordinates and final pending counts',async()=>{
 const {TileDocument,packFormalBatch}=await import('../../../prototypes/brush-rt/dist/rt/renderer.mjs');
 const b=new CanonicalBuilder(makeBundle(),[1,2]);
 for(let i=0;i<80;i++)b.accept(sample(10+i,60+6*Math.sin(i/9),i*6,.35+.6*i/80));
 b.finish();
 const {preset,commands}=b.record();
 for(const [pass,size] of [['instances',256],['bounded',16],['bounded',32],['bounded',64]]){
  const d=new TileDocument(TILE,TILE);
  d.strandPass=pass;d.strandBatch=size;
  d.append(1,preset,commands);d.end(1,preset);
  const jobs=d.peekMany(100),{params}=packFormalBatch(jobs);
  assert.equal(jobs.length,Math.ceil(commands.length/size)+1);
  assert.equal(jobs.at(-1).commit,true);
  assert.deepEqual(jobs.flatMap(j=>j.commands),commands);
  jobs.forEach((j,i)=>{
   const p=params.subarray(i*64,i*64+64);
   if(!j.commit){
    assert.equal(p[3],pass==='instances'?2:0);
    if(pass==='bounded')for(const c of j.commands){
     assert.ok(p[40]<=Math.min(c[0],c[16])&&p[42]>=Math.max(c[0],c[16]));
     assert.ok(p[41]<=Math.min(c[1],c[17])&&p[43]>=Math.max(c[1],c[17]));
    }
   }
   d.complete(j);
  });
  assert.equal(d.count,0);assert.equal(d.jobs.length,0);
 }
});

test('worker replay retains every original double and the same filtered tile jobs',async()=>{
 const {TileDocument,compactWorkerReplay}=await import('../dist/rt/renderer.mjs');
 const b=new CanonicalBuilder(makeBundle(),[1,2]);
 for(let i=0;i<83;i++)b.accept(sample(10+i,60+10*Math.sin(i/9),i*6,.35+.6*i/83));
 b.finish();
 const record=b.record(),commands=record.commands;
 const jobs=()=>{
  const d=new TileDocument(TILE*2,TILE);
  d.append(1,record.preset,record.commands,new Set(['0,0']));d.end(1,record.preset);
  return d.jobs.flatMap(job=>job.commands.map(c=>Array.from(c)));
 };
 const expected=jobs();
 compactWorkerReplay(record);
 const packed=record.commands;
 assert.ok((packed.seed.byteLength+packed.data.byteLength)<commands.length*24*8*.75);
 assert.deepEqual(Array.from(packed,c=>Array.from(c)),commands);
 assert.deepEqual(jobs(),expected);
});

test('a whole tapered bundle can reuse its final section without changing the journal',()=>{
 for(const context of [{},{wrapDimensions:[128,128]}]){
  const b=new CanonicalBuilder(makeBundle(),[1,2],0,context);
  b.accept(sample(1,40,1,.45));b.accept(sample(17,34,8,.88));
  const result=b.finish();
  assert.ok(result.length>0);assert.deepEqual(b.record(result),b.record());
 }
});
