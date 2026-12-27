import {expect,it,vi} from 'vitest';
import {LineIndex,PATH_MARK,SIDE} from './lineIndex';
import {coverage} from './coverage';
import {openBoundary} from './openBoundary';
import {recordBoundary} from './sourceBlocks';
import type {FillImage} from './worker';

const width=503,height=320;
const settings={method:'line' as const,tolerance:15,gap:19,autoGap:true,underpaint:true,opacity:1,
 color:'#307399',erase:false,contiguous:true,closedOnly:false,antialias:true};
const points=[{x:32.75,y:45}];
function fixture(draw:(plot:(x:number,y:number,path?:boolean)=>void)=>void):FillImage{
 const source=new Uint8Array(width*height*4),ids=new Set<number>(),extents=new Uint32Array(16);
 draw((x,y,path)=>{
  const p=(y*width+x)*4;
  source[p+3]=255;if(path)source[p]=PATH_MARK;
  const id=Math.floor(x/SIDE)+Math.floor(y/SIDE)*2,k=id*4;
  extents[k]=ids.has(id)?Math.min(x,extents[k]!):x;
  extents[k+1]=ids.has(id)?Math.min(y,extents[k+1]!):y;
  extents[k+2]=Math.max(x+1,extents[k+2]!);
  extents[k+3]=Math.max(y+1,extents[k+3]!);
  ids.add(id);
 });
 recordBoundary(source,width,height,ids,undefined,extents);
 return {source,width,height,settings};
}

it('proves an outside tap on narrow strokes across tile seams, including tracked paths',async()=>{
 const sent:unknown[]=[];
 class Worker{
  onmessage:((e:MessageEvent)=>void)|null=null;
  postMessage(data:unknown){sent.push(data);queueMicrotask(()=>this.onmessage?.({data:{}} as MessageEvent));}
  terminate(){}
 }
 vi.stubGlobal('Worker',Worker);
 try{
  const {runFill}=await import('./run');
  const image=fixture(plot=>{
   for(let x=54;x<444;x++)for(let y=253;y<261;y++)plot(x,y,y===256);
  });
  const job={type:'fill' as const,...image,points,target:null,selection:null,alphaLocked:false,
   graph:null,output:'pixels' as const,sparse:true};
  await runFill({type:'prepare-lines',...image,settings:{...settings,closedOnly:true}});
  const index=new LineIndex(width,height);
  index.update(image.source,settings.tolerance,settings.gap,undefined,undefined,true);
  const expected=coverage(index,index.select(settings,points),settings,null,null);
  expect((await runFill(job)).runs).toEqual(expected);
  expect(expected).toEqual(Uint32Array.of(0,0,width,height,255));
  expect(sent).toHaveLength(0);
  await runFill({...job,points:[{x:256,y:255}]});
  await runFill({...job,settings:{...settings,underpaint:false}});
  await runFill({...job,settings:{...settings,autoGap:false}});
  await runFill({...job,settings:{...settings,closedOnly:true}});
  await runFill({...job,selection:{width,height,alpha:new Uint8Array(width*height)}});
  expect(sent).toHaveLength(5);
  await runFill({type:'prepare-lines',...image,settings:{...settings,erase:true}});
  await runFill({type:'prepare-lines',...image,settings:{...settings,condition:'color'}});
  expect(sent).toHaveLength(7);
 }finally{vi.unstubAllGlobals();vi.resetModules();}
});

it('never assumes that a hole, edge, possible bridge or uncaptured image is open',()=>{
 const closed=fixture(plot=>{
  for(let i=0;i<20;i++){
   plot(237+i,245);plot(237+i,264);plot(237,245+i);plot(256,245+i);
  }
 });
 expect(openBoundary(closed)).toBe(false);
 expect(openBoundary(fixture(plot=>plot(0,80)))).toBe(false);
 const gap=fixture(plot=>{
  for(let y=120;y<294;y++)if(y<252||y>258)plot(265,y,true);
 });
 expect(openBoundary(gap)).toBe(false);
 const noGap={...gap,settings:{...settings,gap:0}};
 expect(openBoundary(noGap)).toBe(true);
 expect(openBoundary(gap)).toBe(false);
 expect(openBoundary({...noGap,source:noGap.source.slice()})).toBe(false);
 expect(openBoundary({...noGap,width:height,height:width})).toBe(false);
});

it('matches full-size adaptive closure at offset and near-diagonal tip angles',()=>{
 let proved=0;
 for(let slope=-5;slope<=5;slope++)for(const tracked of [true,false]){
  const image=fixture(plot=>{
   for(let x=209;x<300;x++)plot(x,252+Math.round((x-256)*slope/6),tracked);
  });
  if(!openBoundary(image))continue;
  proved++;
  const index=new LineIndex(width,height);
  index.update(image.source,settings.tolerance,settings.gap,undefined,undefined,true);
  expect(index.regions).toHaveLength(1);
  expect(coverage(index,index.select(settings,points),settings,null,null)).toEqual(Uint32Array.of(0,0,width,height,255));
 }
 expect(proved).toBeGreaterThan(10);
});
