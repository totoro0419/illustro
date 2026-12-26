import {expect,it,vi} from 'vitest';
import {CoreDocument,mergeCoreRecovery,type CoreRecoveryPacketV1} from '@illustro/core';
import {PersistenceCoordinator} from './coordinator';
vi.mock('./portable',()=>({openDecodedPortableDocument:vi.fn()}));

it('keeps 128 queued strokes on a failed write, retries without input and recovers in order',async()=>{
  vi.useFakeTimers();
  const d=new CoreDocument({width:128,height:128}),layer=d.defaultRasterLayerId,base=d.capturePersistenceSnapshot();
  const frames:CoreRecoveryPacketV1[]=[],sizes:number[]=[];
  class Writer{
    onmessage!:(e:unknown)=>void;
    postMessage(m:{id:number;type:string;packet:CoreRecoveryPacketV1;prior:{packet:CoreRecoveryPacketV1}[]}){
      const reply=(ok:boolean,result:unknown)=>this.onmessage({data:{id:m.id,ok,result,error:'temporary failure'}});
      if(m.type!=='protect')return reply(true,{});
      sizes.push(1+m.prior.length);
      if(sizes.length===1)return reply(false,null);
      frames.push(...m.prior.map(x=>x.packet),m.packet);
      const sequence=m.packet.handoff.commitSequence;
      reply(true,{sequence,protectedThrough:sequence,documentId:d.root.documentId});
    }
    terminate(){}
  }
  const events=new EventTarget();
  vi.stubGlobal('window',globalThis);vi.stubGlobal('document',events);
  vi.stubGlobal('addEventListener',events.addEventListener.bind(events));
  vi.stubGlobal('removeEventListener',events.removeEventListener.bind(events));
  vi.stubGlobal('Worker',Writer);
  const c=new PersistenceCoordinator();
  try{
    await c.initialize({document:d,selectedLayerId:layer});
    for(let i=0;i<128;i++){
      const tx=d.begin('stroke');
      tx.recordRasterOperation(layer,{kind:'brush.stroke',schemaVersion:1,parameters:{}},
        [{tileX:0,tileY:0,bounds:{x0:0,y0:0,x1:64,y1:64},workUnits:1,commandIndices:[0]}]);
      c.noteCommit(d,tx.commit().persistence);
    }
    await expect(c.flushPrepared()).rejects.toThrow('temporary failure');
    expect(c.state.queueLength).toBe(128);
    await vi.advanceTimersByTimeAsync(600);
    expect(c.state).toMatchObject({queueLength:0,protectedThrough:'128',storageError:null,protectionPending:false});
    expect(sizes).toEqual(Array(17).fill(8));
    const recovered=CoreDocument.restore({snapshot:mergeCoreRecovery(base,frames),blockPayloads:new Map()});
    expect(recovered.head).toBe(d.head);
    recovered.undo();expect(recovered.head).toBe(frames[126]!.revision.id);
    recovered.redo();expect(recovered.head).toBe(d.head);
  }finally{c.destroy();vi.unstubAllGlobals();vi.useRealTimers();}
});

it('never publishes a missing revision after packet construction fails and retries in order',async()=>{
 vi.useFakeTimers();
 const d=new CoreDocument({width:64,height:64}),layer=d.defaultRasterLayerId;
 const writes:string[]=[],heads:string[]=[];
 class Writer{
   onmessage!:(e:unknown)=>void;
   postMessage(m:{id:number;type:string;packet:CoreRecoveryPacketV1;prior:{packet:CoreRecoveryPacketV1}[];revisionId:string}){
     if(m.type==='set-head')heads.push(m.revisionId);
     const sequence=m.packet?.handoff.commitSequence;
     if(m.type==='protect')writes.push(...m.prior.map(x=>x.packet.handoff.commitSequence),sequence);
     this.onmessage({data:{id:m.id,ok:true,result:{sequence,protectedThrough:sequence,documentId:d.root.documentId}}});
   }
   terminate(){}
 }
 const events=new EventTarget();
 vi.stubGlobal('window',globalThis);vi.stubGlobal('document',events);
 vi.stubGlobal('addEventListener',events.addEventListener.bind(events));
 vi.stubGlobal('removeEventListener',events.removeEventListener.bind(events));vi.stubGlobal('Worker',Writer);
 const c=new PersistenceCoordinator();
 try{
   await c.initialize({document:d,selectedLayerId:layer});
   const capture=vi.spyOn(d,'captureRecoveryPacket').mockImplementation(()=>{throw Error('packet preparation failed');});
   const draw=()=>{
     const tx=d.begin('stroke');
     tx.recordRasterOperation(layer,{kind:'brush.stroke',schemaVersion:1,parameters:{}},
       [{tileX:0,tileY:0,bounds:{x0:0,y0:0,x1:64,y1:64},workUnits:1,commandIndices:[0]}]);
     c.noteCommit(d,tx.commit().persistence);
   };
   draw();
   await expect(c.retry()).rejects.toThrow('packet preparation failed');
   draw();
   await expect(c.barrier()).rejects.toThrow();
   expect(writes).toEqual([]);expect(heads).toEqual([]);
   expect(c.state).toMatchObject({queueLength:2,protectedThrough:'0',protectionPending:true});
   capture.mockRestore();
   await Promise.all([c.retry(),c.retry()]);
   expect(writes).toEqual(['1','2']);expect(heads).toEqual([d.head]);
   expect(c.state).toMatchObject({queueLength:0,protectedThrough:'2',storageError:null,protectionPending:false});
 }finally{c.destroy();vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();}
});
