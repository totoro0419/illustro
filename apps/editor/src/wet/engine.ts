import {paintChunks,type Patch,type WetJob,type WetSettings} from './paint';
import type {WetDab} from './dynamics';
import {WetRaster,type WetBlock,type WetResume} from './raster';

export type StrokeSetup={carried?:Float64Array;settings:WetSettings;alphaLocked:boolean;width:number;height:number;span:number};
export type StrokePacket={kind:'stroke';id:number;setup?:StrokeSetup;incoming:WetBlock[];outgoing:number[];dabs:WetDab[];last?:boolean};
export type Request=StrokePacket|{kind:'repair';id:number;job:WetJob}|{kind:'release';id:number};
type Eviction={key:number;resume:WetResume};
export type Reply=
  |{kind:'stroke';id:number;patches:Patch[];evicted:Eviction[]}
  |{kind:'repair';id:number;pixels:Uint8ClampedArray;changed:boolean}
  |{kind:'error';id:number;message:string};

// One engine per worker, or one shared local engine when workers are unavailable.
// Packets for a given stroke are strictly sequential, independent of other jobs.
export class WetEngine {
  private readonly sessions=new Map<number,WetRaster>();
  private readonly repairs=new Set<number>();

  async process(request:Request):Promise<Reply|null>{
    const {id}=request;
    if(request.kind==='release'){
      this.sessions.delete(id);
      this.repairs.delete(id);
      return null;
    }
    if(request.kind==='repair'){
      this.repairs.add(id);
      try{
        const chunks=paintChunks(request.job);
        for(let step=chunks.next();;step=chunks.next()){
          if(step.done)return {kind:'repair',id,...step.value};
          await new Promise(resolve=>setTimeout(resolve,0));
          if(!this.repairs.has(id))return null;
        }
      }finally{this.repairs.delete(id);}
    }
    if(request.setup){
      const {settings,alphaLocked,width,height,span}=request.setup;
      this.sessions.set(id,new WetRaster(settings,alphaLocked,{x:0,y:0,width,height},span));
    }
    const raster=this.sessions.get(id);
    if(!raster)throw Error('筆の処理が中断されました。');
    // The final packet can close its session without an extra round trip
    // or serializing pages the caller will never need to resume.
    if(request.last)this.sessions.delete(id);
    const evicted:Eviction[]=[];
    for(const key of request.outgoing){
      const resume=raster.release(key,!request.last);
      if(resume)evicted.push({key,resume});
    }
    for(const block of request.incoming)raster.add(block);
    let seed=request.setup?.carried;
    for(const dab of request.dabs){raster.stamp(dab,seed);seed=undefined;}
    return {kind:'stroke',id,patches:request.last?raster.finish():raster.patches(),evicted};
  }
}
