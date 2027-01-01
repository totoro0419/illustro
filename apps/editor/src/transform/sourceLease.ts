import type {CoreDocument} from '@illustro/core';

type Resolved=NonNullable<ReturnType<CoreDocument['resolvedPlane']>>;
type Plane=Omit<Resolved,'size'|'uniform'>&{size:128|256;uniform?:Resolved['uniform']};
type Part=NonNullable<ReturnType<Plane['copy']>>&{solid?:number};
type Page={buffer:ArrayBuffer;parts:Part[];last:boolean;count:number;side:128|256;overClear:boolean};

// Reopening an existing transform resolves its frozen original against
// transparent black. The first application retains hidden RGB verbatim.
export function overTransparent<T extends Uint8Array>(pixels:T){
  for(let i=3;i<pixels.length;i+=4)
    if(!pixels[i])pixels[i-3]=pixels[i-2]=pixels[i-1]=0;
  return pixels;
}

// The native plane and the worker read from the same frozen revision.
// Only the worker needs a contiguous image. A later edit of the original
// keeps a separate buffer for its own Undo stack.
export class SourceLease {
  private permanent?:Uint8Array;
  constructor(
    private readonly plane:Plane,
    private readonly read:()=>Uint8Array,
    private readonly nativeSource?:(()=>HTMLCanvasElement|undefined)|undefined,
    private readonly overClear=false
  ){}
  get bounds(){return this.plane.bounds;}
  pixels(){return this.permanent??=this.overClear?overTransparent(this.read()):this.read();}
  projected(){return this.nativeSource?.();}
  draw(ctx:CanvasRenderingContext2D,x:number,y:number){
    const shown=this.projected();
    if(shown){ctx.drawImage(shown,-x,-y);return;}
    const side=this.plane.size,block=new ImageData(side,side),buffer=new Uint8Array(block.data.buffer);
    for(let i=0;i<this.plane.count;i++){
      const p=this.plane.copy(i,buffer,true);
      if(p)ctx.putImageData(block,p.x-x,p.y-y,0,0,p.width,p.height);
    }
  }
  // Backpressure is explicit. At most two 1 MiB pages are ever in flight.
  // No frame-sized allocation or strided writes on the input thread.
  open(){
    const {port1,port2}=new MessageChannel();
    const side=this.plane.size,bytes=side*side*4;
    let index=0;
    const close=()=>port1.close();
    const fail=()=>{port1.postMessage(null);close();};
    port1.onmessageerror=fail;
    port1.onmessage=({data:buffer}:MessageEvent<ArrayBuffer>)=>{
      try{
        const parts:Part[]=[];
        // A swatch costs one word and needs no slot on the page. Limit
        // even an all-solid message, so the input thread still yields.
        let at=0;
        while(at<buffer.byteLength&&index<this.plane.count&&parts.length<256){
          const shape=this.plane.uniform?.(index);
          if(shape)parts.push(shape);
          else{
            parts.push(this.plane.copy(index,new Uint8Array(buffer,at,bytes))!);
            at+=bytes;
          }
          index++;
        }
        const last=index===this.plane.count;
        port1.postMessage({buffer,parts,last,count:this.plane.count,side,overClear:this.overClear} satisfies Page,[buffer]);
        if(last)close();
      }catch{fail();}
    };
    return {port:port2,close};
  }
}

// Worker side. The final partial block can contain transparent padding,
// and blocks need not arrive in scan order. Only publish a complete source.
export function receivePlane(port:MessagePort,width:number,height:number,prepareDense?:()=>void){
  return new Promise<Uint8Array<ArrayBuffer>>((resolve,reject)=>{
    // A final single-use render can return this allocation to the GL
    // upload. Pad to the last renderer tile, without exposing padding
    // as extra pixels to the resampler or the original editor.
    const n=width*height*4,capacity=Math.ceil(width/128)*Math.ceil(height/128)*128*128*4;
    const rent=n>=8*1024*1024&&capacity<=64*1024*1024&&capacity<=n*1.125;
    const pixels=new Uint8Array(new ArrayBuffer(rent?capacity:n),0,n);
    const words=new Uint32Array(pixels.buffer,0,n/4);
    const request=(buffer:ArrayBuffer)=>port.postMessage(buffer,[buffer]);
    const fail=()=>{port.close();reject(Error('変形する元画像を読み込めませんでした。'));};
    port.onmessageerror=fail;
    port.onmessage=({data}:MessageEvent<Page|null>)=>{
      if(!data){fail();return;}
      try{
        const {buffer,parts,last,side}=data,bytes=side*side*4;
        // The remaining pages give a cold worker time to load its helpers.
        // A solid fill or a handful of sparse tiles needs none of them.
        if(prepareDense&&!last&&data.count*bytes>=n/2&&parts.some(p=>p.solid===undefined)){
          prepareDense();
          prepareDense=undefined;
        }
        const page=new Uint8Array(buffer);
        let at=0;
        for(const {x,y,width:w,height:h,solid} of parts){
          if(solid!==undefined){
            if(solid)for(let j=0,row=y*width+x;j<h;j++,row+=width)words.fill(solid,row,row+w);
            continue;
          }
          let src=at,dest=(y*width+x)*4;
          at+=bytes;
          for(let j=0;j<h;j++,src+=side*4,dest+=width*4)
            pixels.set(page.subarray(src,src+w*4),dest);
        }
        if(last){port.close();resolve(data.overClear?overTransparent(pixels):pixels);}
        else request(buffer);
      }catch{fail();}
    };
    request(new ArrayBuffer(1024*1024));
    request(new ArrayBuffer(1024*1024));
  });
}
