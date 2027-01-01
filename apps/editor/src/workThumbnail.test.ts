import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createCanvas,ImageData as CanvasImage,loadImage} from '@napi-rs/canvas';
import {TILE} from '@illustro/brush-rt';
import {captureWorkImage} from './workThumbnail';
import {BrushSurface} from './brushSurface';

const yes=()=>true;
const ink={surfaceId:'ink',opacity:1,visible:true};
const paper={surfaceId:'paper',opacity:1,visible:true,baseColor:'white' as const};
const tile=(surfaceKey:string,x:number,rgba:number[])=>{
  const pixels=new Uint8Array(TILE*TILE*4);
  for(let offset=0;offset<pixels.length;offset+=4)pixels.set(rgba,offset);
  return {key:x/TILE+',0',surfaceKey,x,y:0,pixels};
};
const pixels=async(blob:Blob)=>{
  const image=await loadImage(new Uint8Array(await blob.arrayBuffer()));
  const canvas=createCanvas(image.width,image.height),context=canvas.getContext('2d');
  context.drawImage(image,0,0);
  return context.getImageData(0,0,image.width,image.height);
};

beforeEach(()=>{
  vi.stubGlobal('ImageData',CanvasImage);
  vi.stubGlobal('OffscreenCanvas',function(width:number,height:number){
    const canvas=createCanvas(width,height);
    return Object.assign(canvas,{convertToBlob:async()=>new Blob([new Uint8Array(await canvas.encode('png'))],{type:'image/png'})});
  });
});
afterEach(()=>vi.unstubAllGlobals());

it('composes clipped paint over paper with absolute masks before scaling and excludes hidden layers',async()=>{
  const base=tile('ink',128,[255,0,0,255]);
  base.pixels[7]=0;
  const top=tile('top',128,[0,0,255,255]),hidden=tile('hidden',128,[0,0,0,255]);
  const layers=[paper,ink,{...ink,surfaceId:'top',clipSurfaceId:'ink',opacity:.5,
    mask:{enabled:true,inverted:false,density:1,shape:'rectangle' as const,x:128,y:0,width:2,height:128}},
    {...ink,surfaceId:'hidden',visible:false}];
  const image=await pixels(await captureWorkImage({backend:{tiles:[base,top,hidden]}},layers,131,1,yes));
  expect([...image.data.slice(127*4)]).toEqual([255,255,255,255,128,0,128,255,255,255,255,255,255,0,0,255]);
});

it('uses only settled full-document groups, preserving thin lines on both sides of a seam',async()=>{
  const groups=new Map();
  for(const x of [0,512]){
    const element=createCanvas(512,8),ctx=element.getContext('2d');
    ctx.fillStyle='#000';ctx.fillRect(x?0:511,0,1,8);
    groups.set(x+',0',{x,y:0,element});
  }
  const host={paperConfirmed:true,sentStyles:[{surfaceKey:'ink',visible:true,opacity:1}],
    documentPresentation:{tiles:groups},backend:{tiles:[tile('ink',0,[255,0,0,255])]}};
  const result=await pixels(await captureWorkImage(host,[ink],4096,8,yes));
  expect([result.width,result.height]).toEqual([1024,2]);
  expect(result.data[3]).toBe(0);
  for(const x of [127,128])expect(result.data[x*4+3]).toBeCloseTo(64,0);
  host.sentStyles[0]!.opacity=.2;
  const actual=await pixels(await captureWorkImage(host,[ink],4096,8,yes));
  expect([...actual.data.slice(0,4)]).toEqual([255,0,0,255]);
  expect(actual.data[127*4+3]).toBe(0);
});

it('refuses an incomplete group set and bounds optional tile transfers',async()=>{
  const tiles=Array.from({length:17},(_,i)=>tile('ink',i*TILE,[32,72,16,255]));
  const calls:number[]=[];
  const host={paperConfirmed:true,sentStyles:[{surfaceKey:'ink',visible:true,opacity:1}],
    documentPresentation:{tiles:new Map([['0,0',{x:0,y:0,element:createCanvas(512,4)}]])},
    backend:{tiles:tiles.map(t=>({...t,pixels:undefined})),
      readTiles:async(requests:{surfaceId:string;key:string}[],optional:boolean)=>{
        expect(optional).toBe(true);calls.push(requests.length);
        return requests.map(r=>({...r,pixels:tiles.find(t=>t.key===r.key)!.pixels}));
      }}};
  const result=await pixels(await captureWorkImage(host,[ink],17*TILE,4,yes));
  expect(calls).toEqual([16,1]);
  for(let i=0;i<result.data.length;i+=4)expect([...result.data.slice(i,i+4)]).toEqual([32,72,16,255]);
});

it('rejects a changed document during the GPU barrier and a stale result during encoding',async()=>{
  const surface=Object.create(BrushSurface.prototype);
  const doc={head:'before',root:{}};
  Object.defineProperty(surface,'busy',{value:false});
  Object.assign(surface,{controller:{document:doc},renderer:{async drain(){doc.head='after';}}});
  await expect(surface.captureWorkThumbnail()).rejects.toThrow('描画状態が変更');
  let current=true;
  const capture=captureWorkImage({backend:{tiles:[]}},[paper],8,8,()=>current);
  current=false;
  await expect(capture).rejects.toThrow('stale');
});

it('reuses settled groups but clears in-place erasure, replacement, and removed groups',async()=>{
  const make=(x:number)=>{
    const element=createCanvas(512,8),ctx=element.getContext('2d');
    ctx.fillStyle='#f00';ctx.fillRect(0,0,512,8);
    return {element,x,y:0,paintSerial:1};
  };
  const a=make(0),b=make(512);
  const groups=new Map([['0,0',a],['512,0',b]]);
  const host={paperConfirmed:true,sentStyles:[{surfaceKey:'ink',visible:true,opacity:1}],
    documentPresentation:{tiles:groups},backend:{tiles:[]}};
  const capture=async()=>pixels(await captureWorkImage(host,[ink],2048,8,yes));
  expect((await capture()).data[3]).toBe(255);
  a.element.getContext('2d').clearRect(0,0,512,8);a.paintSerial++;
  const erased=await capture();
  expect(erased.data[3]).toBe(0);
  expect(erased.data[256*4+3]).toBe(255);
  groups.set('0,0',make(0));
  expect((await capture()).data[3]).toBe(255);
  groups.delete('512,0');
  expect((await capture()).data[256*4+3]).toBe(0);
});
