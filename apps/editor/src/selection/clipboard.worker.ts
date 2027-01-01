import {alphaMask,applyMask} from './maskPixels';
/** C06 large pixel operations on a dedicated worker, never the pen input thread. */
type Req=Readonly<{id:number;type:'move'|'cut'|'copy';width:number;height:number;
  image:Uint8ClampedArray;mask:Uint8Array;dx?:number;dy?:number}>;

// pixels.ts lends this worker its own transferred snapshot. Visit the
// destination in memmove order: neither the source pixel nor the original
// destination has been written when we read them. No second RGBA buffer.
function move(image:Uint8ClampedArray,mask:Uint8Array,width:number,height:number,dx:number,dy:number){
  if(!Number.isSafeInteger(dx)||!Number.isSafeInteger(dy))throw Error('移動距離が不正です。');
  const left=Math.min(width,Math.max(0,-dx)),right=Math.max(0,Math.min(width,width-dx));
  // Reject a clipped painted selection before modifying any pixel. Only
  // the strips which leave the canvas need inspection.
  for(let y=0;y<height;y++){
    const valid=y+dy>=0&&y+dy<height;
    for(let x=0;x<width;){
      if(valid&&x===left&&right>left){x=right;continue;}
      const p=y*width+x++;
      if(mask[p]&&image[p*4+3])
        throw Error('絵の一部がキャンバスの外に出ます。元の絵を守るため移動を中止しました。移動距離を短くしてください。');
    }
  }
  const delta=dy*width+dx,step=delta>0?-1:1;
  const first=step>0?0:width-1,last=step>0?width:-1;
  const packed=image.byteOffset%4?null:new Uint32Array(image.buffer,image.byteOffset,width*height);
  for(let y=step>0?0:height-1;y>=0&&y<height;y+=step){
    const valid=y-dy>=0&&y-dy<height;
    for(let x=first;x!==last;x+=step){
      const p=y*width+x,i=p*4,q=p-delta,j=q*4;
      // Four opaque source pixels replace the destination, irrespective
      // of its old alpha. Read all four first, even for a one-pixel move.
      const leftX=step>0?x:x-3;
      if(packed&&valid&&leftX>=0&&leftX+4<=width&&leftX>=dx&&leftX+4<=width+dx){
        const from=step>0?q:q-3,to=step>0?p:p-3;
        if((mask[from]!&mask[from+1]!&mask[from+2]!&mask[from+3]!)===255){
          const a=packed[from]!,b=packed[from+1]!,c=packed[from+2]!,d=packed[from+3]!;
          if((a&b&c&d&alphaMask)===alphaMask){
            packed[to]=a;packed[to+1]=b;packed[to+2]=c;packed[to+3]=d;
            x+=3*step;continue;
          }
        }
      }
      // Preserve the two independent byte roundings of maskImage and
      // eraseMaskedPixels before the source-over step at feathered edges.
      const a=valid&&x>=dx&&x<width+dx?Math.round(image[j+3]!*mask[q]!/255):0;
      const b=Math.round(image[i+3]!*(255-mask[p]!)/255);
      if(!a){
        image[i+3]=b;
        if(!b)image[i]=image[i+1]=image[i+2]=0;
      }else if(!b||a===255){
        if(packed)packed[p]=packed[q]!;
        else for(let k=0;k<3;k++)image[i+k]=image[j+k]!;
        image[i+3]=a;
      }else{
        const sa=a/255,da=b/255,outA=sa+da*(1-sa);
        for(let k=0;k<3;k++)image[i+k]=Math.round((image[j+k]!*sa+image[i+k]!*da*(1-sa))/outA);
        image[i+3]=Math.round(outA*255);
      }
    }
  }
}

self.onmessage=(event:MessageEvent<Req>)=>{
  const {id,type,width,height,image,mask,dx=0,dy=0}=event.data;
  try{
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||
      width*height>64_000_000||image.length!==width*height*4||mask.length!==width*height)
      throw Error('画素処理に必要なデータが不足しています。');
    if(type==='move')move(image,mask,width,height,dx,dy);
    else applyMask(image,mask,type==='copy');
    (self as unknown as Worker).postMessage({id,ok:true,pixels:image},[image.buffer]);
  }catch(error){
    (self as unknown as Worker).postMessage({id,ok:false,error:error instanceof Error?error.message:String(error)});
  }
};

export {};
