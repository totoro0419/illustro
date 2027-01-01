import {afterEach,describe,expect,it,vi} from 'vitest';
import {initialTransform} from './geometry';
import {CoreDocument} from '@illustro/core';
import {SourceLease,receivePlane} from './sourceLease';
import {createTransformPreviewRunner} from './run';
import {createPreset} from '@illustro/brush-rt';

type PreviewMessage={kind:string;pixels?:Uint8Array;settings:{dx:number}};
class FakeWorker{
  static instances:FakeWorker[]=[];
  messages:PreviewMessage[]=[];
  stopped=false;
  onmessage:((event:MessageEvent)=>void)|null=null;
  onerror:((event:ErrorEvent)=>void)|null=null;
  constructor(){FakeWorker.instances.push(this);}
  postMessage(message:PreviewMessage){
    this.messages.push(message);
    queueMicrotask(()=>{if(!this.stopped)this.onmessage?.({data:{pixels:new Uint8ClampedArray(4)}} as MessageEvent);});
  }
  terminate(){this.stopped=true;}
}
afterEach(()=>{vi.unstubAllGlobals();FakeWorker.instances.length=0;});

describe('C07 preview worker image caching',()=>{
  it('streams the immutable source once across a pose change, and can reopen it after interruption',async()=>{
    class Receiver extends FakeWorker{
      override postMessage(message:PreviewMessage,transfer:Transferable[]=[]){
        const posted=structuredClone(message,{transfer}) as PreviewMessage&{input?:MessagePort};
        if(posted.input){
          void receivePlane(posted.input,1,1).then(pixels=>super.postMessage({...posted,pixels}));
        }else super.postMessage(posted);
      }
    }
    vi.stubGlobal('Worker',Receiver);
    const rgba=()=>Uint8Array.of(5,10,20,35),read=vi.fn(rgba);
    const copy=vi.fn((_i:number,buffer:Uint8Array)=>{
      buffer.set(rgba());return {x:0,y:0,width:1,height:1};
    });
    const lease=new SourceLease({size:256,count:1,bounds:null,copy},read);
    const job={pixels:lease,width:1,height:1,settings:initialTransform,selection:null,outputWidth:1,outputHeight:1};
    const runner=createTransformPreviewRunner();
    const signal=new AbortController();
    const preview=runner.run(job,signal.signal);
    await Promise.resolve();
    signal.abort();
    await expect(preview).rejects.toBeDefined();
    await runner.finish({...job,settings:{...initialTransform,dx:2}});
    expect(read).not.toHaveBeenCalled();expect(copy).toHaveBeenCalledOnce();
    expect(FakeWorker.instances[0]!.messages[0]!.pixels).toEqual(rgba());
    expect(FakeWorker.instances[0]!.messages[1]).not.toHaveProperty('pixels');
    runner.dispose();
    const editable=lease.pixels(),next=createTransformPreviewRunner();
    await next.finish(job);
    expect(FakeWorker.instances[1]!.messages[0]!.pixels).toEqual(rgba());
    expect(copy).toHaveBeenCalledTimes(2);
    expect(lease.pixels()).toBe(editable);expect(editable).toEqual(rgba());
    next.dispose();
  });
  it('recycles two packed pages across sparse and partial blocks, including hidden RGB',async()=>{
    const width=1121,height=717,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
    const original=new Uint8Array(width*height*4);
    for(let i=0;i<original.length;i++)original[i]=(i*i+i*19)%251;
    for(let i=0;i<256;i++)original.fill(0,i*width*4,(i*width+256)*4);
    original.set([4,3,2,0],original.length-4);
    const tx=doc.begin('source');tx.replaceLayerRaster(id,original);tx.commit();
    const plane=doc.resolvedPlane(id)!;
    expect(plane.count).toBeGreaterThan(8);
    const lease=new SourceLease(plane,()=>{throw Error('unexpected contiguous read');});
    const {port,close}=lease.open();
    doc.undo();
    const prepare=vi.fn();
    const received=await receivePlane(port,width,height,prepare);
    expect(prepare).toHaveBeenCalledOnce();
    close();
    expect(received.length).toBe(original.length);
    expect(received.every((v,i)=>v===original[i])).toBe(true);
  });
  it('interleaves solid and mixed source blocks on a page and crops padded edges',async()=>{
    const width=1410,height=717,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
    const pixels=new Uint8Array(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const p=(y*width+x)*4;
      pixels[p]=x>>>8;pixels[p+1]=(x>>>8)%2?y&255:31;pixels[p+3]=y>>>8?255:0;
    }
    const tx=doc.begin('interleaved');tx.replaceLayerRaster(id,pixels);tx.commit();
    const plane=doc.resolvedPlane(id)!,copy=vi.spyOn(plane,'copy');
    const lease=new SourceLease(plane,()=>{throw Error('expected pages');});
    const {port,close}=lease.open();
    const result=await receivePlane(port,width,height);
    close();
    expect(copy.mock.calls.length).toBeGreaterThan(0);
    expect(copy.mock.calls.length).toBeLessThan(plane.count);
    expect(result.every((v,i)=>v===pixels[i])).toBe(true);
  });
  it('clears hidden RGB only when reopening a frozen source and never edits the revision',async()=>{
    const raw=Uint8Array.of(54,17,33,0,8,27,41,1);
    const plane={size:256 as const,count:1,bounds:null,copy:(_:number,b:Uint8Array)=>{
      b.set(raw);return {x:0,y:0,width:2,height:1};
    }};
    for(const reopen of [true,false]){
      const lease=new SourceLease(plane,()=>raw.slice(),undefined,reopen);
      const {port,close}=lease.open();
      const expected=reopen?Uint8Array.of(0,0,0,0,8,27,41,1):raw;
      expect(await receivePlane(port,2,1)).toEqual(expected);
      expect(lease.pixels()).toEqual(expected);
      close();
    }
    expect(raw[0]).toBe(54);
  });
  it('resends the immutable original after a retired worker buffer, even if apply needs retrying',async()=>{
    const buffer=new ArrayBuffer(64),retire:import('./affineDetails').AffineDetails={retireInput:true};
    class RetiringWorker extends FakeWorker{
      override postMessage(message:PreviewMessage&{retireInput?:boolean}){
        this.messages.push(message);
        queueMicrotask(()=>this.onmessage?.({data:{pixels:new Uint8ClampedArray(4),
          ...(message.retireInput?{retired:buffer}:{})}} as MessageEvent));
      }
    }
    vi.stubGlobal('Worker',RetiringWorker);
    const runner=createTransformPreviewRunner(),pixels=Uint8Array.of(3,4,5,6);
    const job={pixels,width:1,height:1,settings:initialTransform,selection:null,outputWidth:1,outputHeight:1};
    await runner.run(job);
    await runner.finish(job,undefined,retire,true);
    expect(retire.retired).toBe(buffer);
    new Uint8Array(retire.retired!).fill(17);
    await runner.run(job);
    const sent=FakeWorker.instances[0]!.messages;
    expect(sent[1]?.pixels).toBeUndefined();
    expect(sent[2]?.pixels).toEqual(Uint8Array.of(3,4,5,6));
    runner.dispose();
  });
  it('rejects an interrupted source instead of publishing partial pixels',async()=>{
    const lease=new SourceLease({size:256,count:1,bounds:null,copy:()=>{throw Error('read failed');}},()=>new Uint8Array());
    const {port,close}=lease.open();
    await expect(receivePlane(port,2,1)).rejects.toThrow();
    close();
  });
  it('transfers an independent staging buffer once without detaching drag and mask sources',async()=>{
    const sent:PreviewMessage[]=[];
    class Receiver extends FakeWorker{
      override postMessage(message:PreviewMessage,transfer:ArrayBuffer[]=[]){
        const received=structuredClone(message,{transfer});
        sent.push(received);super.postMessage(received);
      }
    }
    vi.stubGlobal('Worker',Receiver);
    const runner=createTransformPreviewRunner();
    const width=2048,height=1024,pixels=new Uint8Array(width*height*4),alpha=new Uint8Array(width*height);
    pixels[pixels.length-1]=85;alpha[0]=216;
    const job={pixels,width,height,settings:initialTransform,selection:{width,height,alpha},outputWidth:128,outputHeight:64};
    await runner.run(job);
    await runner.finish({...job,outputWidth:width,outputHeight:height});
    expect(pixels.at(-1)).toBe(85);expect(alpha[0]).toBe(216);
    expect(sent[0]?.pixels?.at(-1)).toBe(85);
    expect((sent[0] as {selection?:typeof job.selection}).selection?.alpha[0]).toBe(216);
    expect(sent[1]).not.toHaveProperty('pixels');expect(sent[1]).not.toHaveProperty('selection');
    runner.dispose();
  });
  it('sends original-edit brush resources once while streaming successive pressure samples',async()=>{
    vi.stubGlobal('Worker',FakeWorker);
    const runner=createTransformPreviewRunner(),preset=createPreset('original','original');
    const job={pixels:new Uint8Array(16),width:2,height:2,settings:initialTransform,selection:null,outputWidth:2,outputHeight:2,
      originalStroke:{preset,samples:[{x:1,y:1,t:1,pressure:.5,pointerType:'pen'}],seed:[1,2] as [number,number],alphaLocked:false}};
    await runner.run(job);await runner.run({...job,originalStroke:{...job.originalStroke,samples:[...job.originalStroke.samples,{x:2,y:1,t:2,pressure:1,pointerType:'pen'}]}});
    const sent=FakeWorker.instances[0]!.messages as Array<PreviewMessage&{originalStroke:{preset?:unknown;samples:unknown[]}}>;
    expect(sent[0]!.originalStroke.preset).toBe(preset);expect(sent[1]!.originalStroke.preset).toBeUndefined();
    expect(sent[1]!.originalStroke.samples).toHaveLength(2);runner.dispose();
  });
  it('reuses a worker and sends source pixels only if the source changes',async()=>{
    vi.stubGlobal('Worker',FakeWorker);
    const runner=createTransformPreviewRunner(),pixels=new Uint8Array(4);
    const job={pixels,width:1,height:1,settings:initialTransform,selection:null,outputWidth:1,outputHeight:1};
    await runner.run(job);
    await runner.run({...job,settings:{...initialTransform,dx:3}});
    await runner.run({...job,pixels:new Uint8Array(4)});
    const worker=FakeWorker.instances[0]!;
    expect(FakeWorker.instances).toHaveLength(1);
    expect(worker.messages.map(message=>message.kind)).toEqual(['cached','cached','cached']);
    expect(worker.messages[0]!.pixels).toBe(pixels);
    expect(worker.messages[1]!.pixels).toBeUndefined();
    expect(worker.messages[2]!.pixels).toBeDefined();
    runner.dispose();expect(worker.stopped).toBe(true);
  });
  it('rejects a canceled preview without posting pixels',async()=>{
    vi.stubGlobal('Worker',FakeWorker);
    const runner=createTransformPreviewRunner(),signal=new AbortController();
    signal.abort();
    const job={pixels:new Uint8Array(4),width:1,height:1,settings:initialTransform,selection:null,outputWidth:1,outputHeight:1};
    await expect(runner.run(job,signal.signal)).rejects.toBeDefined();
    expect(FakeWorker.instances[0]!.messages).toHaveLength(0);
    runner.dispose();
  });
});

describe('C07-004 transform preview caches later strokes',()=>{
  it('sends post-transform strokes exactly once until the saved pass list changes',async()=>{
    vi.stubGlobal('Worker',FakeWorker);
    const runner=createTransformPreviewRunner();
    const pixels=new Uint8Array(16),postPaint=[{selection:null,records:[{version:2}]}];
    const job={pixels,width:2,height:2,settings:initialTransform,selection:null,postPaint,
      outputWidth:2,outputHeight:2};
    await runner.run(job);
    await runner.run({...job,settings:{...initialTransform,dx:2}});
    await runner.run({...job,postPaint:[]});
    const sent=FakeWorker.instances[0]!.messages as Array<PreviewMessage&{postPaint?:unknown[]}>;
    expect(sent[0]!.postPaint).toBe(postPaint);
    expect(Object.hasOwn(sent[1]!, 'postPaint')).toBe(false);
    expect(sent[2]!.postPaint).toEqual([]);
    runner.dispose();
  });
});

class ControlledWorker{
  static instances:ControlledWorker[]=[];
  messages:PreviewMessage[]=[];
  onmessage:((event:MessageEvent)=>void)|null=null;
  onerror:((event:ErrorEvent)=>void)|null=null;
  stopped=false;
  constructor(){ControlledWorker.instances.push(this);}
  postMessage(message:PreviewMessage){this.messages.push(message);}
  respond(){
    this.onmessage?.({data:{pixels:new Uint8ClampedArray(4)}} as MessageEvent);
  }
  terminate(){this.stopped=true;}
}
describe('C07-011 superseded preview responsiveness',()=>{
  afterEach(()=>{ControlledWorker.instances.length=0;});
  it('rejects an aborted queued preview before the busy worker finishes and does not dispatch it',async()=>{
    vi.stubGlobal('Worker',ControlledWorker);
    const runner=createTransformPreviewRunner();
    const job={pixels:new Uint8Array(4),width:1,height:1,settings:initialTransform,selection:null,
      outputWidth:1,outputHeight:1};
    const first=runner.run(job);
    await Promise.resolve();
    const worker=ControlledWorker.instances[0]!;
    expect(worker.messages).toHaveLength(1);
    const controller=new AbortController();
    const canceled=runner.run({...job,settings:{...initialTransform,dx:2}},controller.signal);
    controller.abort(new Error('古い変形を取り消しました'));
    await expect(canceled).rejects.toThrow('古い変形を取り消しました');
    expect(worker.messages).toHaveLength(1);
    worker.respond();
    await first;
    // Drain the queued continuation before checking that no stale job ran.
    await Promise.resolve();
    await Promise.resolve();
    expect(worker.messages).toHaveLength(1);
    runner.dispose();
  });
  it('unblocks an aborted in-flight caller but keeps the next worker reply paired with its request',async()=>{
    vi.stubGlobal('Worker',ControlledWorker);
    const runner=createTransformPreviewRunner();
    const job={pixels:new Uint8Array(4),width:1,height:1,settings:initialTransform,selection:null,
      outputWidth:1,outputHeight:1};
    const controller=new AbortController();
    const first=runner.run(job,controller.signal);
    await Promise.resolve();
    const worker=ControlledWorker.instances[0]!;
    expect(worker.messages).toHaveLength(1);
    controller.abort(new Error('この表示は不要です'));
    await expect(first).rejects.toThrow('この表示は不要です');
    const second=runner.run({...job,settings:{...initialTransform,dx:4}});
    expect(worker.messages).toHaveLength(1);
    worker.respond();
    await vi.waitFor(()=>expect(worker.messages).toHaveLength(2));
    expect(worker.messages[1]!.settings.dx).toBe(4);
    worker.respond();
    await expect(second).resolves.toBeInstanceOf(Uint8ClampedArray);
    runner.dispose();
  });
});
