import {describe,expect,it} from 'vitest';
import {TILE} from '@illustro/brush-rt';
import {paintWet,type Area,type Point,type WetSettings} from './paint';
import {startWetStream} from './run';
import {wetPresets} from './presets';
import {WetPath} from './dynamics';
import {WetRaster} from './raster';

const span=TILE*2;
function source(area:Area){
  const {width,height}=area,pixels=new Uint8ClampedArray(width*height*4),selection=new Uint8Array(width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=x+area.x,v=y+area.y,i=y*width+x;
    pixels.set([u%251,(u+v)%127,v%223,(u+3*v)%5?192:0],4*i);
    selection[i]=u%17===0?0:v%4?255:128;
  }
  return {destination:{area,pixels},reference:null,selection};
}

async function compare(settings:WetSettings,points:Point[],width:number,height:number,lock:boolean){
  const area={x:0,y:0,width,height},data=source(area);
  const result=paintWet({...data,settings,points,offset:{x:0,y:0},alphaLocked:lock});
  const output=data.destination.pixels.slice();
  let reads=0,count=0,dabs=0;
  const stream=startWetStream(settings,width,height,lock,new AbortController().signal,async target=>{
    expect(target.x%span+target.y%span).toBe(0);
    reads++;
    return source(target);
  },(patches,n,stamps)=>{
    expect(n).toBeGreaterThanOrEqual(count);
    expect(stamps).toBeGreaterThanOrEqual(dabs);
    count=n;dabs=stamps;
    for(const {pixels,area:a} of patches){
      for(let y=0;y<a.height;y++)output.set(pixels.subarray(y*a.width*4,(y+1)*a.width*4),((y+a.y)*width+a.x)*4);
    }
  });
  stream.append(points.slice(0,2));
  await new Promise(r=>setTimeout(r,0));
  stream.append(points.slice(2));
  await stream.finish();
  expect(count).toBe(points.length);
  expect(dabs).toBe(Array.from(new WetPath(settings).batches(points,true)).reduce((n,b)=>n+b.dabs.length,0));
  const mismatch=output.findIndex((value,i)=>value!==result.pixels[i]);
  expect(mismatch,settings.mode+' at '+mismatch).toBe(-1);
  return reads;
}

describe('incremental wet strokes',()=>{
  it('transfers only newly damaged pixels after the seed and retains the full wet contour',()=>{
    const area={x:0,y:0,width:span,height:span},data=source(area);
    const settings={...wetPresets[0]!.settings,size:16,color:[150,64,240]};
    const raster=new WetRaster(settings,false,area,span),path=new WetPath(settings);
    const points=Array.from({length:16},(_,i)=>({x:24+i*9,y:110+i,t:i*8}));
    raster.add({key:0,input:data});
    const output=data.destination.pixels.slice();
    let bytes=0;
    for(const [i,point] of points.entries()){
      for(const batch of path.batches([point],i===points.length-1))for(const dab of batch.dabs)raster.stamp(dab);
      const [patch]=raster.patches();
      expect(patch).toBeDefined();
      const {area:a,pixels}=patch!;
      bytes+=pixels.byteLength;
      for(let y=0;y<a.height;y++)output.set(pixels.subarray(y*a.width*4,(y+1)*a.width*4),((y+a.y)*span+a.x)*4);
    }
    const expected=paintWet({...data,settings,points,offset:{x:0,y:0},alphaLocked:false});
    expect(output.every((n,i)=>n===expected.pixels[i])).toBe(true);
    expect(bytes).toBeLessThan(2*output.byteLength);
    expect(raster.release(0)!.area.width).toBeGreaterThan(130);
  });
  it('matches the one-shot renderer through tile corners, masks and direction reversals',async()=>{
    const points=[{x:218,y:224,pressure:.15,t:0},{x:265,y:251,pressure:.72,t:20},
      {x:249,y:270,pressure:1,t:55},{x:230,y:232,pressure:.4,t:68}];
    for(const i of [0,3,12,13,20,23,24,25,27]){
      const settings={...wetPresets[i]!.settings,color:[150,64,240],size:i===3?105:24};
      const reads=await compare(settings,points,303,301,!!(i%2));
      expect(reads).toBe(4);
    }
  });
  it('retains pigment and wet contours after a cold page is revisited',async()=>{
    const width=43*span+4;
    const points=[{x:2,y:4},{x:width-1,y:5},{x:1,y:5}];
    const reads=await compare({...wetPresets[0]!.settings,color:[200,30,80],size:12},points,width,11,false);
    expect(reads).toBeGreaterThan(44);
  });
  it('processes every point of a large diagonal without reading the entire rectangle',async()=>{
    const n=5000,points=Array.from({length:n},(_,i)=>({x:i,y:i,pressure:.5}));
    let processed=0,reads=0;
    const stream=startWetStream({...wetPresets[12]!.settings,size:7},n,n,false,new AbortController().signal,
      async area=>{
        reads++;expect(Math.abs(area.x-area.y)).toBeLessThanOrEqual(span);
        return {destination:{area,pixels:new Uint8ClampedArray(area.width*area.height*4)},reference:null,selection:null};
      },(_,count)=>{processed=count;});
    stream.append(points);await stream.finish();
    expect(processed).toBe(n);
    expect(reads).toBeLessThan(65);
  });
  it('suppresses late reads when a stroke is cancelled',async()=>{
    const abort=new AbortController();
    let updates=0;
    const stream=startWetStream(wetPresets[0]!.settings,32,32,false,abort.signal,async area=>{
      abort.abort();
      return source(area);
    },()=>{updates++;});
    stream.append([{x:10,y:10}]);
    await expect(stream.finish()).rejects.toMatchObject({name:'AbortError'});
    expect(updates).toBe(0);
  });
});

it('shares prepared dabs and returns a crop from the first contact when the receiver holds the base',async()=>{
  const area={x:0,y:0,width:span,height:span},data=source(area);
  const settings={...wetPresets[0]!.settings,size:16,color:[11,23,255]};
  const path=new WetPath(settings),points=[{x:98,y:83},{x:129,y:119},{x:98,y:83}];
  const expected=paintWet({...data,settings,points,offset:{x:0,y:0},alphaLocked:false});
  const out=data.destination.pixels.slice();
  let bytes=0,applied=0,sent=0;
  const stream=startWetStream(settings,span,span,false,new AbortController().signal,
    async a=>({...source(a),seeded:true}),(patches,_processed,n)=>{
      applied=n;
      for(const {area:a,pixels} of patches){
        bytes+=pixels.byteLength;
        for(let i=0;i<a.height;i++)
          out.set(pixels.subarray(4*i*a.width,4*(i+1)*a.width),4*((i+a.y)*span+a.x));
      }
    });
  for(const [i,point] of points.entries())for(const batch of path.batches([point],i===points.length-1,2000)){
    sent+=batch.dabs.length;
    stream.appendBatch(batch);
  }
  await stream.finish();
  expect(applied).toBe(sent);
  expect(bytes).toBeLessThan(out.byteLength/8);
  expect(out.every((n,i)=>n===expected.pixels[i])).toBe(true);
});
