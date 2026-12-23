import {afterEach,expect,it,vi} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {createPreset,TILE} from '@illustro/brush-rt';
import {CpuDrawingHost} from './cpuDrawingHost';
import {renderFrozenArtworkOnCpu,type FrozenExport} from './export/basicExport';

afterEach(()=>vi.unstubAllGlobals());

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
  await host.restore([]);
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
