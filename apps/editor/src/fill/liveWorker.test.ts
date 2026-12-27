import {afterEach,expect,it,vi} from 'vitest';
import type {FillJob} from './worker';
afterEach(()=>{vi.unstubAllGlobals();vi.resetModules();});
it('reuses the full source, releases it silently, and requests it again after release',async()=>{
 const replies:unknown[]=[];
 const scope={onmessage:null as ((event:{data:FillJob|{type:'live-end';id:string}})=>void)|null,
  postMessage:(value:unknown)=>{replies.push(value);}};
 vi.stubGlobal('self',scope);
 await import('./worker');
 const settings={method:'color' as const,tolerance:0,gap:0,opacity:1,color:'#ff0000',erase:false,contiguous:true,closedOnly:false};
 const context={width:2,height:1,source:new Uint8Array(8).fill(255),target:null,selection:null,alphaLocked:false,asSelection:false};
 const send=(data:FillJob|{type:'live-end';id:string})=>scope.onmessage!({data});
 send({type:'live-fill',id:'gesture',context,settings,points:[{x:0,y:0}]});
 expect(replies[0]).toMatchObject({preview:{width:2,height:1}});
 send({type:'live-fill',id:'gesture',settings,points:[{x:1,y:0}]});
 expect(replies[1]).toEqual(replies[0]);
 send({type:'live-end',id:'older'});expect(replies).toHaveLength(2);
 send({type:'live-fill',id:'gesture',settings,points:[{x:1,y:0}]});
 expect(replies[2]).toEqual(replies[0]);
 send({type:'live-end',id:'gesture'});expect(replies).toHaveLength(3);
 send({type:'live-fill',id:'gesture',settings,points:[{x:1,y:0}]});
 expect(replies[3]).toEqual({previewMissing:true});
});
it('asks for the omitted destination before previewing an erase gesture',async()=>{
 const replies:unknown[]=[];
 const scope={onmessage:null as ((event:{data:FillJob&{omitted?:boolean}})=>void)|null,
  postMessage:(value:unknown)=>{replies.push(value);}};
 vi.stubGlobal('self',scope);
 await import('./worker');
 const settings={method:'color' as const,tolerance:15,gap:0,opacity:1,color:'#ff0000',erase:false,contiguous:true,closedOnly:false};
 const context={width:3,height:1,source:new Uint8Array(12),target:null,selection:null,alphaLocked:false,asSelection:false};
 const job={type:'live-fill' as const,id:'x',settings,points:[{x:1,y:0}]};
 scope.onmessage!({data:{...job,context,omitted:true}});
 scope.onmessage!({data:{...job,settings:{...settings,erase:true}}});
 expect(replies[0]).toMatchObject({preview:{width:3,height:1}});
 expect(replies[1]).toEqual({previewMissing:true});
});

it('skips the worker only for proved empty boundary images and unrestricted direct taps',async()=>{
 const sent:unknown[]=[];
 class Worker{
  onmessage:((e:MessageEvent)=>void)|null=null;
  postMessage(data:unknown){sent.push(data);queueMicrotask(()=>this.onmessage?.({data:{}} as MessageEvent));}
  terminate(){}
 }
 vi.stubGlobal('Worker',Worker);
 const {runFill}=await import('./run');
 const {recordBoundary}=await import('./sourceBlocks');
 const width=121,height=179,source=new Uint8Array(width*height*4);
 recordBoundary(source,width,height,new Set());
 const settings={method:'line' as const,underpaint:true,tolerance:15,gap:19,autoGap:true,opacity:1,
  color:'#144966',erase:false,contiguous:true,closedOnly:false};
 const job={type:'fill' as const,source,width,height,settings,points:[{x:.25,y:1.2}],target:null,selection:null,
  alphaLocked:false,graph:null,output:'pixels' as const,sparse:true};
 await runFill({type:'prepare-lines',source,width,height,settings});
 expect((await runFill(job)).runs).toEqual(Uint32Array.of(0,0,width,height,255));
 expect((await runFill({...job,settings:{...settings,antialias:true}})).runs).toEqual(Uint32Array.of(0,0,width,height,255));
 expect(sent).toHaveLength(0);
 await runFill({...job,settings:{...settings,closedOnly:true}});
 await runFill({...job,points:[{x:-1,y:2}]});
 await runFill({...job,source:source.slice()});
 await runFill({...job,selection:{width,height,alpha:new Uint8Array(width*height)}});
 expect(sent).toHaveLength(4);
});

it('returns an exact solid paint overlay without a worker and never skips a target-dependent hit',async()=>{
 const sent:unknown[]=[];
 class Worker{
  onmessage:((e:MessageEvent)=>void)|null=null;
  postMessage(data:unknown){sent.push(data);queueMicrotask(()=>this.onmessage?.({data:{}} as MessageEvent));}
  terminate(){}
 }
 vi.stubGlobal('Worker',Worker);
 const {runFill}=await import('./run');
 const {recordBoundary}=await import('./sourceBlocks');
 const width=1301,height=711,source=new Uint8Array(width*height*4);
 recordBoundary(source,width,height,new Set());
 const context={source,width,height,target:null,selection:null,alphaLocked:false,asSelection:false,displayColor:true};
 const settings={method:'line' as const,underpaint:true,tolerance:15,gap:19,autoGap:true,opacity:.63,
  color:'#144966',erase:false,contiguous:true,closedOnly:false};
 const job={type:'live-fill' as const,id:'a',context,settings,points:[{x:0,y:123}]};
 const {preview,localPreview}=await runFill(job);
 expect(localPreview).toBe(true);
 expect(preview?.width).toBe(512);
 expect([...preview!.pixels.slice(-4)]).toEqual([20,73,102,Math.round(Math.round(.63*112)*255/112)]);
 const blue=await runFill({...job,context:{...context,asSelection:true}});
 expect([...blue.preview!.pixels.slice(-4)]).toEqual([43,161,238,112]);
 expect(sent).toHaveLength(0);
 await runFill({...job,settings:{...settings,erase:true}});
 await runFill({...job,context:{...context,alphaLocked:true}});
 await runFill({...job,settings:{...settings,condition:'transparent'}});
 expect(sent).toHaveLength(3);
});

it('sends a cropped boundary once to preview and final fill, preserving corrected ink at a clipped edge',async()=>{
 const {runFill}=await import('./run');
 const {BoundaryWindow,joinSource,recordBoundary}=await import('./sourceBlocks');
 const {PATH_MARK}=await import('./extension');
 const width=1033,height=773,source=new BoundaryWindow(1024,768,9,5,width,height);
 source.data.set([PATH_MARK,0,0,255],source.data.length-4);
 const extents=new Uint32Array(5*4*4);
 extents.set([width-1,height-1,width,height],19*4);
 recordBoundary(source.data,width,height,new Set([19]),undefined,extents);
 const sent:{pieces?:Parameters<typeof joinSource>[0];sourceId:number;source?:unknown;context?:{source:unknown}}[]=[];
 class Worker{
  onmessage:((e:MessageEvent)=>void)|null=null;
  postMessage(data:typeof sent[number]){sent.push(data);queueMicrotask(()=>this.onmessage?.({data:{}} as MessageEvent));}
  terminate(){}
 }
 vi.stubGlobal('Worker',Worker);
 const context={width,height,source,target:null,selection:null,alphaLocked:false,asSelection:false};
 const settings={method:'line' as const,underpaint:true,tolerance:15,gap:19,autoGap:true,opacity:1,
  color:'#144966',erase:false,contiguous:true,closedOnly:false};
 const points=[{x:13,y:5}];
 await runFill({type:'live-fill',id:'edge',context,settings,points});
 await runFill({...context,type:'fill',settings,points,graph:null,output:'pixels',sparse:true});
 expect(sent).toHaveLength(2);
 expect(sent[0]!.context?.source).toBeNull();
 expect(sent[0]!.pieces?.[0]!.rgba.length).toBe(4);
 expect([...joinSource(sent[0]!.pieces!,width,height).slice(-4)]).toEqual([PATH_MARK,0,0,255]);
 expect(sent[1]!.sourceId).toBe(sent[0]!.sourceId);
 expect(sent[1]!.source).toBeNull();
 expect(sent[1]!.pieces).toBeUndefined();
});
