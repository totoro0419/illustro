import {describe,expect,it,vi} from 'vitest';
import {TILE} from '@illustro/brush-rt';
import {paintWet,type Area,type Point,type WetSettings} from './paint';
import {initialWetBudget,startWetStream} from './run';
import {wetPresets} from './presets';
import {WetPath} from './dynamics';
import {WetRaster} from './raster';
import {WetDiffusion} from './diffusion';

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
  it('skips a uniform blur across a seam only if the destination still matches its entire halo',()=>{
    const settings={...wetPresets[23]!.settings,size:92};
    const area={x:0,y:0,width:span*2,height:96};
    const dab=[...new WetPath(settings).batches([{x:span,y:47,pressure:.86}],true)][0]!.dabs[0]!;
    const filter=vi.spyOn(WetDiffusion.prototype,'begin');
    try{
      for(const difference of ['none','donor','destination','hidden']){
        const raster=new WetRaster(settings,false,area,span);
        for(let key=0;key<2;key++){
          const page={...area,x:key*span,width:span};
          const pixels=new Uint8ClampedArray(span*area.height*4).fill(145);
          if(difference==='hidden')for(let i=3;i<pixels.length;i+=4)pixels[i]=0;
          const reference={area:page,pixels:pixels.slice()};
          const donor=reference.pixels;
          if(key&&difference==='donor'){
            for(let y=26;y<70;y++)donor.fill(0,4*(y*span+10),4*(y*span+30));
          }
          if(key&&difference==='destination')pixels[4*(47*span+1)]=0;
          raster.add({key,input:{destination:{area:page,pixels},selection:null,reference}});
        }
        filter.mockClear();
        raster.stamp(dab);
        expect(filter).toHaveBeenCalledTimes(difference==='none'?0:1);
        expect(raster.patches().length===0,difference).toBe(difference==='none');
      }
    }finally{filter.mockRestore();}
  });
  it('keeps an oil tip off its untouched neighbour but follows the rotated fibres across it',async()=>{
    const settings={...wetPresets[13]!.settings,size:192,color:[65,170,120]};
    const start={x:176,y:100,t:0,pressure:1};
    // The old square reads the next 256 px page. The flat tip is only
    // 124 px wide here, until a vertical movement turns the bristles.
    expect(await compare(settings,[start],320,224,false)).toBe(1);
    expect(await compare(settings,[start,{...start,y:195,t:60}],320,224,true)).toBe(2);
  });
  it('crosses the live budget only once and keeps every reversal, mask and wet edge',async()=>{
    const area={x:0,y:0,width:385,height:108},input=source(area);
    const settings={...wetPresets[0]!.settings,size:128,water:0,color:[185,87,42]};
    const points=[147,314,113,348,138].map((x,i)=>({x,y:51+(i%2)*16,pressure:1,t:i*81}));
    const expected=paintWet({...input,settings,points,offset:{x:0,y:0},alphaLocked:false});
    const dabs=Array.from(new WetPath(settings).batches(points,true)).flatMap(b=>b.dabs);
    const cost=(count:number)=>dabs.slice(0,count).reduce((s,d)=>s+4*d.r*d.r,0);
    expect(cost(3)).toBe(initialWetBudget);
    expect(cost(4)).toBeGreaterThan(initialWetBudget);
    const clock=vi.spyOn(performance,'now').mockReturnValue(0);
    let shown=0,handoffs=0,submitted=0,processed=0;
    const pixels=input.destination.pixels.slice();
    try{
      const stream=startWetStream(settings,area.width,area.height,false,new AbortController().signal,
        async a=>({...source(a),seeded:true}),(patches,_,n)=>{
          processed=n;
          for(const {area:a,pixels:part} of patches)for(let j=0;j<a.height;j++)
            pixels.set(part.subarray(j*a.width*4,(j+1)*a.width*4),((a.y+j)*area.width+a.x)*4);
        },{accepts:n=>n===submitted,read:a=>({...source(a),seeded:true}),show:()=>shown++,handOff:()=>handoffs++});
      for(const count of [3,4,1,3,4,dabs.length-15]){
        const first=submitted;submitted+=count;
        stream.appendBatch({dabs:dabs.slice(first,submitted),processed:submitted});
        await Promise.resolve();
      }
      await Promise.all([stream.finish(),stream.finish()]);
      expect(shown).toBe(1);expect(handoffs).toBe(1);
      expect(processed).toBe(dabs.length);
      expect(pixels.findIndex((v,i)=>v!==expected.pixels[i])).toBe(-1);
    }finally{clock.mockRestore();}
  });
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

it('keeps the whole stroke offline when both WebAssembly and the worker are blocked',async()=>{
  const area={x:0,y:0,width:264,height:85},input=source(area);
  const settings={...wetPresets[3]!.settings,size:146,color:[42,118,203]};
  const points=[{x:212,y:42},{x:260,y:29},{x:201,y:68}];
  const expected=paintWet({...input,points,settings,offset:{x:0,y:0},alphaLocked:true});
  const pixels=input.destination.pixels.slice();
  vi.resetModules();
  const local=await import('./run'),kernel=await import('./broad');
  const offline=vi.fn().mockRejectedValue(Error('offline'));
  const wasm=vi.spyOn(WebAssembly,'instantiate').mockRejectedValue(Error('blocked'));
  vi.stubGlobal('fetch',offline);
  vi.stubGlobal('Worker',class {constructor(){throw Error('blocked');}});
  try{
    local.prepareWetWorker();
    await kernel.prepareBroad();
    expect(kernel.broad).toBeUndefined();
    const stream=local.startWetStream(settings,area.width,area.height,true,new AbortController().signal,
      async a=>source(a),patches=>{
        for(const {area:a,pixels:part} of patches)for(let j=0;j<a.height;j++)
          pixels.set(part.subarray(j*a.width*4,(j+1)*a.width*4),((a.y+j)*area.width+a.x)*4);
      });
    stream.append(points);await stream.finish();
    expect(wasm).toHaveBeenCalledTimes(1);expect(offline).not.toHaveBeenCalled();
    expect(pixels.findIndex((v,i)=>v!==expected.pixels[i])).toBe(-1);
  }finally{wasm.mockRestore();vi.unstubAllGlobals();vi.resetModules();}
});

it('filters only a band around a colour boundary and revisits earlier paint after a pressure drop',()=>{
  const settings={...wetPresets[23]!.settings,size:192};
  const area={x:0,y:0,width:span,height:192};
  const pixels=new Uint8ClampedArray(area.width*area.height*4);
  pixels.fill(48,0,pixels.length/2);pixels.fill(232,pixels.length/2);
  const dab=(y:number,pressure:number)=>
    [...new WetPath(settings).batches([{x:128,y,pressure}],true)][0]!.dabs[0]!;
  // The unaligned reference forces the full per-pixel calculation.
  const reference=new Uint8ClampedArray(pixels.length+1).subarray(1);
  reference.set(pixels);
  const narrow=WetRaster.preview(settings,false,area,pixels.slice(),pixels,null,false);
  const full=WetRaster.preview(settings,false,area,pixels.slice(),reference,null,false);
  const filter=vi.spyOn(WetDiffusion.prototype,'begin');
  try{
    const wide=dab(96,1),small=dab(44,.1);
    narrow.stamp(wide);
    const band=filter.mock.calls[0]!;
    expect(band[2]).toBe(96-wide.sampleStep);
    expect(band[3]).toBe(96+wide.sampleStep);
    full.stamp(wide);
    const before=narrow.pixels().slice(),expected=full.pixels();
    expect(before.findIndex((v,i)=>v!==expected[i])).toBe(-1);
    // Its smaller halo is fully inside the first flat colour, yet the
    // tip still overlaps the previous mark after pixels() clears damage.
    expect(small.y+small.r+small.sampleStep).toBeLessThan(96);
    narrow.stamp(small);full.stamp(small);
    const after=narrow.pixels(),referenceAfter=full.pixels();
    expect(after.some((v,i)=>v!==before[i])).toBe(true);
    expect(after.findIndex((v,i)=>v!==referenceAfter[i])).toBe(-1);
  }finally{filter.mockRestore();}
});

it('checks alpha through the water halo without skipping a neighbouring pigment sample',()=>{
  const settings={...wetPresets[0]!.settings,size:80};
  const area={x:0,y:0,width:span,height:span};
  const pixels=new Uint8ClampedArray(span*span*4);
  for(let i=0;i<pixels.length;i+=4)pixels.set([91,52,63,0],i);
  // Non-empty page, but only one vertical band contains pigment.
  for(let y=0;y<span;y++)for(let x=175;x<span;x++)pixels[4*(y*span+x)+3]=147;
  const filter=vi.spyOn(WetDiffusion.prototype,'begin');
  try{
    const raster=new WetRaster(settings,false,area,span);
    raster.add({key:0,input:{destination:{area,pixels},reference:null,selection:null}});
    const dab=(x:number)=>[...new WetPath(settings).batches([{x,y:120,pressure:1}],true)][0]!.dabs[0]!;
    const dry=dab(60),near=dab(125);
    expect(near.x+near.r).toBeLessThan(175);
    expect(near.x+near.r+near.sampleStep).toBeGreaterThan(175);
    raster.stamp(dry);
    expect(filter).not.toHaveBeenCalled();
    raster.stamp(near);
    expect(filter).toHaveBeenCalledTimes(1);
  }finally{filter.mockRestore();}
});
