import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CanonicalBuilder,createPreset,createStrokeInput,referenceBrushes,validateRecord} from '../dist/rt/index.mjs';

const context={studioInput:true,strongFreehand:true,distanceCorrection:true,freehandStabilizationScale:1,stabilizationGeometry:'freehand-v2'};
const pen=(x,y,t,pressure=.65)=>({x,y,t,pressure,pointerType:'pen'});
const plain=createPreset('new-freehand-test','線質');
function draw(points,release,{strength=1,brush=plain,zoom=1,mode=context}={}){
 const p=structuredClone(brush);
 p.stabilization.constant=strength;
 const builder=new CanonicalBuilder(p,[43,12],0,{...mode,freehandStabilizationScale:zoom});
 const live=[];
 for(const q of points){builder.accept(q);live.push(...builder.ready());}
 if(release)builder.release(release);
 live.push(...builder.finish());
 const record=builder.record();
 if(!p.forceFade.enabled)assert.deepEqual(live.map(c=>Array.from(c)),record.commands);
 assert.deepEqual(validateRecord(JSON.parse(JSON.stringify(record))),record);
 return record;
}

test('alternating noise does not continually reset the corner detector at 60–240 Hz',()=>{
 for(const rate of [60,120,240]){
  const samples=Array.from({length:rate+1},(_,i)=>pen(160*i/rate,i%2?-1.8:1.8,1000*i/rate));
  const rms=r=>Math.sqrt(r.geometry.reduce((sum,p)=>sum+p.y*p.y,0)/r.geometry.length);
  const before=draw(samples,null,{mode:{studioInput:true,strongFreehand:true,distanceCorrection:true}});
  const after=draw(samples,samples.at(-1));
  assert.ok(rms(after)<.5&&rms(after)<rms(before)*.3);
  const off=draw(samples,null,{strength:0});
  assert.deepEqual(off.geometry.map(q=>q.y),samples.map(q=>q.y));
 }
});

test('a deliberate corner stays sharp even with a pressure-only event and a reduced display scale',()=>{
 for(const zoom of [.2,1,8]){
  const path=Array.from({length:26},(_,i)=>pen(.2*i/zoom,0,i*4));
  path.push(pen(5/zoom,0,104,.4),pen(5/zoom,.2/zoom,108),pen(5/zoom,.4/zoom,112));
  const result=draw(path,null,{zoom});
  for(let i=0;i<path.length;i++)assert.ok(Math.hypot(path[i].x-result.geometry[i].x,path[i].y-result.geometry[i].y)<1e-8);
 }
});

test('short release-only movement is retained once, without an artificial pressure drop or a long tail',()=>{
 for(const zoom of [.12,1,8]){
  const a=pen(20,40,5),b=pen(20+6/zoom,40,17,0);
  const result=draw([a],b,{zoom});
  assert.equal(result.raw.length,1);
  assert.equal(result.geometry.length,2);
  assert.equal(result.geometry.at(-1).x,b.x);
  assert.equal(result.geometry.at(-1).p,a.pressure);
  for(const invalid of [{...b,x:20+200/zoom},{...b,t:500},{...b,x:20+.3/zoom}]){
   assert.equal(draw([a],invalid,{zoom}).geometry.length,1);
  }
  const wet=createStrokeInput(zoom,1,.5,false);
  wet(a);
  const [end]=wet({...b,phase:'release'});
  assert.equal(end.x,b.x);assert.equal(end.pressure,a.pressure);
 }
 const pair=[pen(10,10,0),pen(24,10,12)];
 assert.equal(draw(pair,pen(12,10,16,0)).geometry.at(-1).x,24);
});

test('adaptive taper uses calibrated pressure for a dot and retains a body in a two-contact dash',()=>{
 const brush=createPreset('tap-test','タップ',{size:10,dynamics:[{source:'pressure',target:'size',mode:'multiply',min:0,max:1,curve:[[0,0],[1,1]]}],
  taper:{size:{start:{mode:'ramp',unit:'distance',length:5,minimum:.1,curve:[[0,0],[1,1]]},
   end:{mode:'release',sampling:'adaptive',unit:'distance',length:12,minimum:.05,curve:[[0,0],[1,1]]}}}});
 const a=pen(40,40,0,.5);
 const tap=draw([a],pen(40,40,12,0),{brush});
 assert.equal(tap.commands[0][2],5);
 assert.equal(tap.commands[0][18],2.5);
 const press=draw([a,pen(40,40,10,1)],pen(40,40,15,0),{brush});
 assert.ok(press.commands.at(-1)[18]>2.5);
 const dash=draw([a],pen(43,40,15,0),{brush});
 assert.ok(dash.commands.some(c=>c[0]>40&&c[0]<43&&c[2]>dash.commands[0][2]));
});

test('wet input and dry geometry share a closed endpoint and the same pressure trajectory',()=>{
 const samples=Array.from({length:49},(_,i)=>pen(40+22*Math.cos(Math.PI*i/24),40+22*Math.sin(Math.PI*i/24),i*9,.5+.3*Math.sin(.4*i)));
 const release=pen(62,40,440,0);
 const dry=draw(samples,release);
 const wet=createStrokeInput(1,1,.5,false);
 const points=samples.flatMap(s=>wet(s)).concat(wet({...release,phase:'release'}));
 assert.ok(Math.hypot(points.at(-1).x-62,points.at(-1).y-40)<.01);
 assert.equal(points.at(-1).x,dry.geometry.at(-1).x);
 assert.equal(points.at(-1).pressure,dry.geometry.at(-1).p);
 for(const brush of referenceBrushes)draw(samples,release,{brush});
});

test('a reversing tapered pen replays the exact published widths',()=>{
 const brush=structuredClone(referenceBrushes.find(b=>b.id==='foundation-g-pen'));
 brush.size=10;brush.forceFade.enabled=false;brush.taper.size.start.length=5;
 brush.taper.size.end={mode:'release',sampling:'adaptive',unit:'distance',length:12,minimum:.06,curve:[[0,0],[.6,.75],[1,1]]};
 const samples=Array.from({length:25},(_,i)=>pen(381+114*Math.min(i/24,1-i/24),21+38*i/24,i*4,1));
 draw(samples,null,{brush,strength:brush.stabilization.constant});
});

test('pressure-only packets preserve a fresh direction for release but cannot extend an old hold',()=>{
 for(const strength of [0,1])for(const firstOnly of [true,false]){
  const start=pen(20,30,0,.4),contact=pen(25,30,4,.5),x=firstOnly?20:25;
  const path=firstOnly?[start]:[start,contact];
  path.push(pen(x,30,9,.7),pen(x,30,14,.8));
  const end=pen(x+5,30,20,0);
  const record=draw(path,end,{strength});
  assert.equal(record.geometry.at(-1).x,x+5);
  const wet=createStrokeInput(1,strength,.5,false);
  for(const p of path)wet(p);
  assert.equal(wet({...end,phase:'release'})[0].x,x+5);
  if(!firstOnly)assert.equal(draw(path,pen(x-5,30,20,0),{strength}).geometry.at(-1).x,x);
  path.push(pen(x,30,67),pen(x,30,86));
  assert.equal(draw(path,pen(x+5,30,90,0),{strength}).geometry.at(-1).x,x);
 }
});
