import type {CombineMode,SelectionShape} from './mask';

type QueuedShape={shape:SelectionShape;mode:CombineMode};
type Work='restore'|'magnetic'|'automatic'|'brush'|'adjust'|'named'|'import';
type ShapeJob={kind:'shape';queue:QueuedShape[]};
type MaskJob=ShapeJob|{kind:Work};

/** Only the owning request may publish or drop its input barrier. A shape
 * queue is part of that request, so cancellation also releases its paths. */
export class SelectionJobs {
  private current:MaskJob|null=null;
  get kind(){return this.current?.kind;}
  get pending(){return !!this.current&&this.current.kind!=='import';}
  start(kind:Work){
    this.cancel();
    const next={kind};
    this.current=next;
    return next;
  }
  enqueue(shape:SelectionShape,mode:CombineMode){
    if(this.current?.kind==='shape'){
      this.current.queue.push({shape,mode});
      return;
    }
    const next={kind:'shape' as const,queue:[] as QueuedShape[]};
    this.current=next;
    return next;
  }
  async drain(job:ShapeJob,first:QueuedShape,apply:(item:QueuedShape)=>Promise<void>,failed:(error:unknown)=>void){
    try{
      for(let item:QueuedShape|undefined=first;item&&this.owns(job);item=job.queue.shift()){
        try{await apply(item);}
        catch(error){if(this.owns(job))failed(error);}
      }
    }finally{this.finish(job);}
  }
  owns(job:MaskJob){return this.current===job;}
  finish(job:MaskJob){if(this.owns(job))this.current=null;}
  cancel(){
    if(this.current?.kind==='shape')this.current.queue.length=0;
    this.current=null;
  }
}
