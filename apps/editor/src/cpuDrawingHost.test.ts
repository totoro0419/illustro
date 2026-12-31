import {afterEach,expect,it,vi} from 'vitest';
import {createCanvas,ImageData as TestImage,type Canvas} from '@napi-rs/canvas';
import {CpuTilePresentation} from './cpuTilePresentation';
import {createPreset,TILE} from '@illustro/brush-rt';
import {CpuDrawingHost} from './cpuDrawingHost';
import {renderFrozenArtworkOnCpu,type FrozenExport} from './export/basicExport';

afterEach(()=>vi.unstubAllGlobals());

it('owns only fresh recovery tiles, retaining their exact pixels across edits and undo',async()=>{
  vi.stubGlobal('requestAnimationFrame',()=>1);vi.stubGlobal('cancelAnimationFrame',()=>{});
  const canvas=createCanvas(1,1),element={getContext:(mode:string)=>mode==='2d'?canvas.getContext('2d'):null};
  const host=new CpuDrawingHost(element as unknown as HTMLCanvasElement,32,32);
  const pixels=new Uint8Array(TILE*TILE*4).fill(255);
  const cache={version:2,revisionId:'head',width:32,height:32,tileSize:TILE,
    layers:[{surfaceId:'paint',tiles:[{key:'0,0',pixels}]}]} as const;
  await host.session.restore([],cache);
  const tile=()=>[...host.backend.tiles.values()][0]!;
  expect(tile().pixels.buffer).not.toBe(pixels.buffer);
  await host.session.restore([],cache,true,undefined,null,true);
  expect(tile().pixels.buffer).toBe(pixels.buffer);
  const {session}=host;
  session.begin(createPreset('cpu-recovery','CPU',{color:[0,0,0],size:12}),0,{},'paint');
  session.accept({x:10,y:12,t:0,pressure:1});
  session.accept({x:17,y:12,t:10,pressure:1});
  const record=(await session.end(null))!;
  await host.waitStroke(session.commitRecord(record,[],'paint'));
  expect(tile().pixels.buffer).not.toBe(pixels.buffer);
  expect(tile().pixels.some(v=>v<255)).toBe(true);
  await session.navigateDerived([{record,keys:['0,0'],surfaceKey:'paint',direction:'undo'}]);
  expect(tile().pixels.buffer).toBe(pixels.buffer);
  expect(pixels.every(v=>v===255)).toBe(true);
  host.destroy();
});

it('commits and restores a canonical mark across CPU tiles',async()=>{
  const make=()=>createCanvas(1,1);
  vi.stubGlobal('document',{createElement:make});
  vi.stubGlobal('requestAnimationFrame',()=>1);vi.stubGlobal('cancelAnimationFrame',()=>{});
  const canvas=make(),element={getContext:(mode:string)=>mode==='2d'?canvas.getContext('2d'):null};
  const host=new CpuDrawingHost(element as unknown as HTMLCanvasElement,140,15);
  const {session}=host,preset=createPreset('cpu-test','CPU test',{color:[0,0,0],size:12});
  session.begin(preset,0,{},'paint');
  session.accept({x:127,y:7,t:0,pressure:1});
  session.accept({x:136,y:7,t:10,pressure:1});
  const record=(await session.end(null))!;
  await host.waitStroke(session.commitRecord(record,[],'paint'));
  const before=await host.read('paint');
  expect(before[(7*140+127)*4+3]).toBeGreaterThan(0);
  expect(before[(7*140+129)*4+3]).toBeGreaterThan(0);
  const request=[{surfaceId:'paint',key:'0,0'},{surfaceId:'paint',key:'1,0'}];
  const tiles=await host.backend.readTiles(request);
  expect(tiles[0]!.pixels.length).toBe(TILE*TILE*4);
  const frozen={revision:'test' as FrozenExport['revision'],name:'CPU test',colorProfileId:'srgb',width:140,height:15,layers:[{surfaceId:'paint',visible:true,opacity:1}],
    strokes:[{surfaceId:'paint',record}]} as FrozenExport;
  expect(await renderFrozenArtworkOnCpu(frozen)).toEqual(new Uint8ClampedArray(before));
  const move={record,keys:['0,0','1,0'],surfaceKey:'paint',direction:'undo'} as const;
  await expect(session.navigateDerived([move,{...move,surfaceKey:'other'}])).rejects.toThrow('Raster baseline');
  expect(await host.read('paint')).toEqual(before);
  await session.navigateDerived([move]);
  expect((await host.read('paint')).some(Boolean)).toBe(false);
  await session.navigateDerived([{...move,direction:'redo'}]);
  expect(await host.read('paint')).toEqual(before);
  await host.restore([]);
  await expect(session.navigateDerived([move])).rejects.toThrow('Raster baseline');
  expect((await host.read('paint')).some(Boolean)).toBe(false);
  await host.restore([{record,surfaceKey:'paint',keys:['0,0','1,0']}]);
  expect(await host.read('paint')).toEqual(before);
  host.destroy();
});

it('previews long selected strokes incrementally and holds the masked result until retired',async()=>{
  const make=()=>createCanvas(1,1);
  vi.stubGlobal('document',{createElement:make});
  vi.stubGlobal('requestAnimationFrame',()=>1);vi.stubGlobal('cancelAnimationFrame',()=>{});
  const canvas=make(),element={getContext:(mode:string)=>mode==='2d'?canvas.getContext('2d'):null};
  const host=new CpuDrawingHost(element as unknown as HTMLCanvasElement,200,20);
  const mask={width:200,height:20,alpha:Uint8Array.from({length:4000},(_,i)=>i%200<25?0:128)};
  const {session}=host,dirty=new Set<string>();
  session.begin(createPreset('cpu-mask','CPU mask',{size:5,opacity:.5}),0,{},'paint',true,mask);
  for(let i=0;i<=4096;i++)session.accept({x:10+i/40,y:10,t:i,pressure:1});
  session.updatePreview(dirty);
  expect(dirty.has('0,0')).toBe(true);
  const pixel=(x:number)=>session.previewLayers(Math.floor(x/TILE)+',0')?.get('paint')?.[(10*TILE+x%TILE)*4+3];
  expect(pixel(12)).toBe(0);
  expect(pixel(90)).toBe(64);
  dirty.clear();session.accept({x:190,y:10,t:4097,pressure:1});session.updatePreview(dirty);
  expect(dirty.has('1,0')).toBe(true);
  expect(pixel(170)).toBe(64);
  const record=(await session.end(null))!;
  session.updatePreview(dirty);
  expect(record.raw).toHaveLength(4098);
  expect(pixel(170)).toBe(64);
  await session.discardUncommitted(record);
  expect(pixel(170)).toBeUndefined();
  expect((await host.read('paint')).some(Boolean)).toBe(false);
  host.destroy();
});

function cpuDisplay(){
  const scratch:Canvas[]=[];
  vi.stubGlobal('document',{createElement:()=>{
    const c=createCanvas(1,1);scratch.push(c);return c;
  }});
  const sheet=new CpuTilePresentation();
  const canvas=createCanvas(512,512),ctx=canvas.getContext('2d');
  const color=(shade:number,alpha:number)=>{
    const pixels=new Uint8ClampedArray(TILE*TILE*4).fill(shade);
    for(let i=3;i<pixels.length;i+=4)pixels[i]=alpha;
    return new TestImage(pixels,TILE,TILE) as unknown as ImageData;
  };
  const draw=(size:number,radius=0)=>sheet.draw(ctx as unknown as CanvasRenderingContext2D,size,size,radius,0);
  return {sheet,ctx,draw,scratch,color};
}

it('shows a continuous field across four rotated fractional CPU tiles and refreshes one tile',()=>{
  const {sheet,ctx,color,draw}=cpuDisplay();
  const image=color(48,255);
  for(const id of ['0,0','1,0','0,1','1,1'])sheet.update(id,image);
  ctx.translate(256.375,256.375);ctx.rotate(.35);ctx.scale(-1.112,1.112);ctx.translate(-128,-128);
  draw(256);
  const pixels=ctx.getImageData(172,172,168,168).data;
  expect(pixels.every((v,i)=>v===(i%4===3?255:48))).toBe(true);
  sheet.update('0,0',color(81,255));draw(256);
  expect(ctx.getImageData(290,240,1,1).data[0]).toBe(81);
  expect(ctx.getImageData(225,270,1,1).data[0]).toBe(48);
});

it('keeps alpha across screen clips and partial repeated edges with bounded memory',()=>{
  const {sheet,ctx,color,draw,scratch}=cpuDisplay();
  const image=color(0,128);
  for(const id of ['0,0','1,0','0,1','1,1'])sheet.update(id,image);
  ctx.translate(256.375,256.375);ctx.rotate(.23);ctx.scale(.25,.25);ctx.translate(-117.5,-117.5);
  draw(235,4);
  const pixels=ctx.getImageData(48,48,416,416).data;
  expect(pixels.every((v,i)=>v===(i%4===3?128:0))).toBe(true);
  ctx.resetTransform();ctx.clearRect(0,0,512,512);
  ctx.scale(1/16,1/16);
  draw(8192);
  expect(ctx.getImageData(4,4,1,1).data[3]).toBe(128);
  expect(ctx.getImageData(100,100,1,1).data[3]).toBe(0);
  expect(scratch).toHaveLength(1);
  expect(scratch[0]!.width*scratch[0]!.height).toBeLessThanOrEqual(2048*2048);
});

it('publishes restored pixels before releasing a transform preview, even without another animation frame',async()=>{
  vi.stubGlobal('document',{createElement:()=>createCanvas(1,1)});
  vi.stubGlobal('requestAnimationFrame',()=>1);vi.stubGlobal('cancelAnimationFrame',()=>{});
  vi.stubGlobal('ImageData',TestImage);
  const canvas=createCanvas(32,32),element={getContext:(mode:string)=>mode==='2d'?canvas.getContext('2d'):null};
  const host=new CpuDrawingHost(element as unknown as HTMLCanvasElement,32,32);
  host.setSurfaceStyles([{surfaceKey:'paint',visible:true,opacity:1}]);
  host.setViewTransform(new Float32Array([32,32,32,32,32,32,1,0,0,0,1,1,0,1]));
  const pixels=new Uint8Array(32*32*4);pixels.set([220,0,0,255],4*(16*32+16));
  await host.restore([],{version:1,revisionId:'test',width:32,height:32,layers:[{surfaceId:'paint',pixels}]});
  expect([...canvas.getContext('2d').getImageData(16,16,1,1).data]).toEqual([220,0,0,255]);
  host.destroy();
});
