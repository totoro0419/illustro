import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CanonicalBuilder,createPreset,createStrokeInput,referenceBrushes,validateRecord} from '../dist/rt/index.mjs';

const context={strongFreehand:true,distanceCorrection:true,studioInput:true,freehandStabilizationScale:1,stabilizationGeometry:'freehand-v4'};
const brush=createPreset('spline-test','手ブレ補正');
const contact=(x,y,t)=>({x,y,t,pointerType:'touch'});
const trace=(step,noise,rate=60)=>Array.from({length:120},(_,i)=>contact(i*step,noise(i),1000*i/rate));
const alternating=i=>i%2?2:-2;
const ripple=i=>1.7*Math.sin(i*1.28)+.8*Math.cos(i*2.52);
function draw(points,strength=1,options={},release,source=brush){
  const preset=structuredClone(source);
  preset.stabilization.constant=strength;
  const b=new CanonicalBuilder(preset,[11,19],0,{...context,...options});
  const live=[];
  for(const p of points){b.accept(p);live.push(...b.ready());}
  if(release)b.release(release);
  live.push(...b.finish());
  const record=b.record();
  if(!preset.forceFade.enabled)assert.deepEqual(live.map(c=>Array.from(c)),record.commands);
  return record;
}
const body=(record)=>record.geometry.slice(20,record.raw.length);
const rms=(record,deviation=q=>q.y)=>Math.sqrt(body(record).reduce((sum,p)=>sum+deviation(p)**2,0)/body(record).length);

test('long alternating contacts no longer disable correction, including at high velocity',()=>{
  for(const step of [2,5,8,16]){
    const raw=trace(step,alternating);
    const old=draw(raw,1,{stabilizationGeometry:'freehand-v2'});
    if(step>=8)assert.ok(rms(old)>1.9);
    assert.ok(rms(draw(raw))<.05);
    const disabled=draw(raw,0);
    assert.deepEqual(disabled.geometry.map(q=>q.y),raw.map(q=>q.y));
    if(step>=8){
      const pen=raw.map(p=>({...p,pointerType:'pen'}));
      assert.ok(rms(draw(raw,.25))<rms(draw(pen,.25)));
    }
  }
});

test('irregular shake and curved contours improve without relying on the alternating pattern',()=>{
  for(const step of [2,5,8,16]){
    const input=trace(step,ripple);
    const off=rms(draw(input,0)),medium=rms(draw(input,.5)),full=rms(draw(input));
    assert.ok(full<medium && medium<off && full<off*.55);
  }
  const arc=trace(1,ripple).map(({y,t},i)=>contact((60+y)*Math.cos(i*Math.PI/30),(60+y)*Math.sin(i*Math.PI/30),t));
  const deviation=q=>Math.hypot(q.x,q.y)-60;
  assert.ok(rms(draw(arc),deviation)<rms(draw(arc,0),deviation)*.7);
});

test('straight motion starts immediately, catches up within 30ms of travel, and never reverses',()=>{
  for(const rate of [30,60,120,240])for(const speed of [.1,.5,1,2]){
    const points=trace(speed*1000/rate,()=>0,rate);
    const {geometry}=draw(points);
    for(let i=1;i<points.length;i++){
      const d=points[i].x-geometry[i].x;
      assert.ok(geometry[i].x>geometry[i-1].x && d>=-1e-8 && d<=Math.min(13,30*speed)+1e-8);
    }
    assert.equal(geometry.at(-1).x,points.at(-1).x);
  }
  let x=0;
  const points=[0,.1,.1,.1,8,6,2,1,1,1,1,1,12,18,6,.5,.2,.1,.1,1,10,12,8,1,1,1].map((d,i)=>contact(x+=d,0,i*16));
  const {geometry}=draw(points);
  for(let i=1;i<geometry.length;i++)assert.ok(geometry[i].x>=geometry[i-1].x);
});

test('continuous blending at both edges, zoom independence and common settings',()=>{
  const points=trace(5,ripple);
  for(const k of [.65,.7,.8,1]){
    const base=draw(points,k);
    const nearby=draw(points,k-.0001);
    const shared=draw(points,0,{commonStabilization:{constant:k} },undefined,
      {...brush,stabilization:{...brush.stabilization,scope:'common'}});
    assert.deepEqual(shared.geometry,base.geometry);
    for(const zoom of [.125,8]){
      const scaled=draw(points.map(p=>({...p,x:p.x/zoom,y:p.y/zoom})),k,{freehandStabilizationScale:zoom});
      base.geometry.forEach((p,i)=>{
        const q=scaled.geometry[i],r=nearby.geometry[i];
        assert.ok(Math.hypot(q.x*zoom-p.x,q.y*zoom-p.y)<1e-7);
        assert.ok(Math.hypot(p.x-r.x,p.y-r.y)<.02);
      });
    }
  }
});

test('dry and wet strokes agree through a sharp corner, pressure hold, pause and final contact',()=>{
  const points=Array.from({length:19},(_,i)=>contact(Math.min(i,10)*4,Math.max(i-10,0)*4,i*16));
  points.splice(11,0,contact(40,0,164));
  points.push(contact(40,38,420),contact(41,42,436),contact(43,48,452));
  const release=contact(44,51,462);
  const record=draw(points,1,{},release);
  const wet=createStrokeInput(1,1,.5,false);
  const samples=points.flatMap(wet).concat(wet({...release,phase:'release'}));
  assert.ok(samples.some(p=>p.x===40&&p.y===0));
  assert.ok(record.commands.some(c=>c[0]===40&&c[1]===0));
  assert.equal(record.geometry[10].x,record.geometry[11].x);
  assert.equal(record.geometry[20].y,38);
  assert.equal(record.geometry.at(-1).x,44);
  assert.equal(samples.length,record.commands.length);
  samples.forEach((p,i)=>assert.ok(Math.hypot(p.x-record.commands[i][0],p.y-record.commands[i][1])<1e-7));
  assert.deepEqual(validateRecord(JSON.parse(JSON.stringify(record))),record);
});

test('preserve replay, sensor response, dots and rejection of a stray lift',()=>{
  const points=trace(4,ripple).slice(0,35).map((p,i)=>({...p,pointerType:'pen',pressure:.5+.3*Math.sin(.4*i)}));
  const lift={...points.at(-1),t:590,x:600,pressure:0};
  for(const source of referenceBrushes){
    const record=draw(points,1,{},lift,source);
    assert.equal(record.geometry.at(-1).x,points.at(-1).x);
    assert.deepEqual(validateRecord(JSON.parse(JSON.stringify(record))),record);
  }
  const pressure=k=>draw(points,k).geometry.slice(0,points.length).map(p=>p.p);
  assert.deepEqual(pressure(0),pressure(1));
  const dot=draw([points[0]],1,{},lift);
  assert.equal(dot.geometry.length,1);
  assert.throws(()=>draw(points,1,{freehandStabilizationScale:undefined}),/unsupported stabilization/);
});

test('v4 damps slow finger motion without changing saved v3 geometry or trailing a sudden flick',()=>{
  const points=trace(2,ripple);
  const old=draw(points,1,{stabilizationGeometry:'freehand-v3'});
  assert.deepEqual(validateRecord(JSON.parse(JSON.stringify(old))),old);
  assert.ok(rms(old)>.4 && rms(old)<.43);
  assert.ok(rms(draw(points))<.15);
  for(const rate of [60,120,240]){
    let seed=32;
    const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const input=trace(120/rate,()=>random()*4-2,rate);
    assert.ok(rms(draw(input))<rms(draw(input,1,{stabilizationGeometry:'freehand-v3'})));
    const tail=input.at(-1);
    input.push(contact(tail.x+100,0,tail.t+8));
    const final=draw(input).geometry[input.length-1];
    assert.ok(Math.hypot(final.x-tail.x-100,final.y)<=13.00001);
  }
});
