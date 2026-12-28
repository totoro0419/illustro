import {TILE,type CanonicalBuilder,type Sample} from '@illustro/brush-rt';
import type {HistoryDirection} from './historyNavigation';
import type {MaskData} from './selection/mask';

type TransformGate={ready:Promise<boolean>;sample:((x:number,y:number)=>number)|undefined};
type Preview={accept:(event:PointerEvent)=>void;release:()=>void;close:()=>void};
type Contact={before:Promise<void>;snapshot?:Promise<void>;record?:Admission['record'];cancelled?:boolean;id:number;events:PointerEvent[];reason:string;preview:Preview|undefined};
type Admission={
  record?:(event:PointerEvent)=>void;
  preview:()=>Preview|undefined;
  prepare:()=>Promise<void>;
  replay:(events:readonly PointerEvent[],reason:string)=>void;
};

/**
 * Raw contacts waiting for another brush engine or a replacement raster.
 * This is NOT the ordinary stroke queue. Submitted strokes and GPU receipts
 * stay with StrokeHandoff and BrushSurface and never wait on their own tail.
 */
export class DeferredInk{
  private current:Contact|null=null;
  private readonly admitted=new Set<Contact>();
  private readonly tiles=new Set<HTMLCanvasElement>();
  private pendingEvents=0;
  private replayActive=false;
  private disposed=false;
  private completion=Promise.resolve();
  private gate?:TransformGate;
  private openBatch:HistoryDirection[]|undefined;
  private commands=0;
  private errorGeneration=0;
  constructor(private failed:(error:unknown)=>void,private changed:()=>void){}

  markFailure(){this.errorGeneration++;}
  changeOwner(failed:(error:unknown)=>void,changed:()=>void){
    this.failed=failed;this.changed=changed;
    for(const contact of this.admitted){
      contact.preview?.close();contact.preview=undefined;
    }
  }
  get count(){return this.admitted.size;}
  get tail(){return this.completion;}
  get replaying(){return this.replayActive;}
  get transform(){return this.gate;}
  get navigating(){return this.commands>0;}
  get touching(){return !!this.current;}
  get penDown(){return this.current?.events[0]?.pointerType==='pen';}

  // Non-ink gestures also separate history requests while their input
  // is waiting off the ink queue for the correct source.
  separateHistory(){this.openBatch=undefined;}
  // Coalesce adjacent history actions only. The next down closes this
  // batch even if the previous publication is still waiting on the GPU.
  navigate(direction:HistoryDirection,prepare:()=>Promise<boolean>,
      apply:(actions:readonly HistoryDirection[])=>Promise<void>){
    if(this.disposed||this.commands>=256||this.current)return false;
    this.commands++;
    if(this.openBatch){this.openBatch.push(direction);return true;}
    const batch=this.openBatch=[direction];
    const generation=this.errorGeneration;
    this.completion=this.completion.then(async()=>{
      if(this.disposed||generation!==this.errorGeneration||!await prepare())return;
      if(this.openBatch===batch)this.openBatch=undefined;
      if(!this.disposed&&generation===this.errorGeneration)await apply(batch);
    }).catch(error=>{this.errorGeneration++;if(!this.disposed)this.failed(error);})
      .finally(()=>{
        if(this.openBatch===batch)this.openBatch=undefined;
        this.commands-=batch.length;
        if(!this.disposed)this.changed();
      });
    return true;
  }

  // An explicit Save reserves this point in the command stream. Resume
  // input as soon as the revision is known, before encoding or file IO.
  boundary<T>(capture:()=>Promise<T>,releasedOnly=false){
    this.openBatch=undefined;
    const epoch=this.errorGeneration;
    this.commands++;
    // An explicit save excludes a contact still down at click time, even
    // when it is released before a preceding transform finishes. Earlier
    // released contacts stay in front of the capture.
    const contact=releasedOnly?this.current:null;
    const result=(contact?.snapshot??contact?.before??this.completion).then(()=>{
      if(this.disposed||this.errorGeneration!==epoch)throw Error('保存前の操作を反映できませんでした。');
      return capture();
    });
    const done=()=>{this.commands--;if(!this.disposed)this.changed();};
    const next=result.then(done,done);
    if(contact)contact.snapshot=next;
    else this.completion=next;
    return result;
  }

  cancelFinger(){
    const active=this.current;
    if(active?.events[0]?.pointerType!=='touch')return;
    active.cancelled=true;active.preview?.close();active.preview=undefined;
    this.current=null;this.changed();
  }
  get overlays():ReadonlySet<HTMLCanvasElement>{return this.tiles;}

  holdTransform(ready:Promise<boolean>,sample?:TransformGate['sample']){
    const gate=this.gate={ready,sample};
    const release=()=>{if(this.gate===gate)delete this.gate;};
    // A rejection is reported by the waiting contact. Always clear the
    // gate, without creating an unhandled rejection from finally().
    void ready.then(release,release);
  }

  enqueue(event:PointerEvent,viewport:HTMLElement,admission:Admission){
    if(this.current||this.replayActive||this.disposed)return;
    // Bound admission only. Never truncate an admitted trace.
    if(this.count>=64||this.pendingEvents>=50000)return 'full';
    event.preventDefault();
    try{viewport.setPointerCapture(event.pointerId);}
    catch(error){
      // Capture can fail if the device disappeared before dispatch.
      // No input or speculative canvas may be retained in that case.
      if(error instanceof DOMException&&error.name==='NotFoundError')return;
      throw error;
    }
    this.openBatch=undefined;
    admission.record?.(event);
    const contact:Contact={before:this.completion,id:event.pointerId,events:[event],reason:'',preview:undefined,record:admission.record};
    try{contact.preview=admission.preview();}catch{/* Raw input survives preview allocation failure. */}
    this.current=contact;
    this.admitted.add(contact);
    this.pendingEvents++;
    this.completion=this.completion.then(()=>{if(!this.disposed&&!contact.cancelled)return admission.prepare();})
      .then(async()=>{
        let seen:Promise<void>|undefined;
        while(contact.snapshot&&contact.snapshot!==seen){seen=contact.snapshot;await seen;}
        if(this.disposed||contact.cancelled)return;
        contact.preview?.close();contact.preview=undefined;
        this.replayActive=true;
        try{admission.replay(contact.events,contact.reason);}
        finally{this.replayActive=false;}
      }).catch(error=>{this.errorGeneration++;if(!this.disposed)this.failed(error);})
      .finally(()=>{
        if(this.disposed)return;
        contact.preview?.close();
        this.admitted.delete(contact);
        this.pendingEvents-=contact.events.length;
        if(this.current===contact)this.current=null;
        this.changed();
      });
  }

  append(event:PointerEvent,finish=false){
    const contact=this.current;
    if(!contact||this.replayActive||event.pointerId!==contact.id)return false;
    this.pendingEvents++;
    contact.record?.(event);
    contact.events.push(event);
    if(finish){contact.preview?.release();this.current=null;}
    else contact.preview?.accept(event);
    return true;
  }

  interrupt(reason:string,id?:number){
    if(!this.current||id!==undefined&&id!==this.current.id)return false;
    this.current.reason=reason;this.current=null;
    return true;
  }

  dispose(){
    this.disposed=true;
    this.current=null;
    delete this.gate;
    for(const contact of this.admitted){
      contact.preview?.close();contact.preview=undefined;
      contact.events.length=0;
    }
    this.admitted.clear();this.pendingEvents=0;
  }

  // Transparent tiles for a top layer or an isolated transform plane. None of these
  // canvases participate in history, persistence or the official renderer.
  preview(e:PointerEvent,initial:CanonicalBuilder,width:number,height:number,mask:MaskData|null,
          viewport:HTMLElement,read:(event:PointerEvent,rect:DOMRect)=>Sample,
          place:(canvas:HTMLCanvasElement)=>void,mount:HTMLElement=viewport):Preview{
    const sample=this.gate?.sample;
    let builder:CanonicalBuilder|undefined=initial;
    const canvases=new Map<string,HTMLCanvasElement>();
    const coverage=new Map<string,Uint8Array|null>();
    let frame=0,closed=false,image:ImageData|undefined;
    const remove=(canvas:HTMLCanvasElement)=>{
      this.tiles.delete(canvas);canvas.remove();canvas.width=canvas.height=1;
    };
    const close=()=>{
      closed=true;builder=undefined;image=undefined;cancelAnimationFrame(frame);
      for(const canvas of canvases.values())remove(canvas);
      canvases.clear();coverage.clear();
    };
    const draw=()=>{
      frame=0;
      if(this.disposed||closed||!builder)return;
      try{
        for(const [key,render] of builder.previewTiles(width,height)){
          let canvas=canvases.get(key);
          if(!render){if(canvas)remove(canvas);canvases.delete(key);continue;}
          const [x=0,y=0]=key.split(',').map(n=>Number(n)*TILE);
          const w=Math.min(TILE,width-x),h=Math.min(TILE,height-y);
          if(!canvas&&this.tiles.size>=128)continue;
          let alpha=coverage.get(key);
          if((mask||sample)&&alpha===undefined){
            alpha=new Uint8Array(TILE*TILE);
            if(sample){
              for(let row=0;row<h;row++)for(let col=0;col<w;col++)alpha[row*TILE+col]=sample(x+col,y+row);
            }else if(mask){
              for(let row=0;row<h;row++){
                const offset=(y+row)*width+x;
                alpha.set(mask.alpha.subarray(offset,offset+w),row*TILE);
              }
            }
            if(!alpha.some(Boolean))alpha=null;
            if(coverage.size<128)coverage.set(key,alpha);
          }
          if(alpha===null)continue;
          if(!canvas){
            canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
            canvas.dataset.docX=String(x);canvas.dataset.docY=String(y);
            canvas.className='illustro-waiting-ink';
            canvas.style.cssText='position:absolute;pointer-events:none;left:0;top:0;transform-origin:0 0;z-index:3;background:transparent';
            place(canvas);
            mount.append(canvas);canvases.set(key,canvas);this.tiles.add(canvas);
          }
          // putImageData copies synchronously. Reuse one zeroed buffer
          // even if the brush crosses several tiles in the same frame.
          if(image)image.data.fill(0);
          else image=new ImageData(TILE,TILE);
          const result=render(image.data,alpha);
          if(result!==image.data)image.data.set(result);
          canvas.getContext('2d')?.putImageData(image,0,0);
        }
      }catch{close();}
    };
    const accept=(event:PointerEvent)=>{
      if(closed||!builder)return;
      try{
        const points=event.getCoalescedEvents?.(),rect=viewport.getBoundingClientRect();
        for(const point of points?.length?points:[event])builder.accept(read(point,rect));
        if(event.type==='pointerdown')draw();
        else if(!frame)frame=requestAnimationFrame(draw);
      }catch{close();}
    };
    accept(e);
    return {accept,close,release(){if(frame){cancelAnimationFrame(frame);draw();}builder=undefined;image=undefined;coverage.clear();}};
  }
}
