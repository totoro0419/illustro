import {alphaMask} from './maskPixels';
import type {MaskData} from './mask';
import type {TileCaptureArea} from './tileCapture';

function clearTransparent(words:Uint32Array,start:number,end:number){
 let p=start;
 for(;p+8<=end;p+=8){
  const a=words[p]!,b=words[p+1]!,c=words[p+2]!,d=words[p+3]!;
  const e=words[p+4]!,f=words[p+5]!,g=words[p+6]!,k=words[p+7]!;
  if((a&b&c&d&e&f&g&k&alphaMask)||!(a|b|c|d|e|f|g|k))continue;
  if(!(a&alphaMask))words[p]=0;
  if(!(b&alphaMask))words[p+1]=0;
  if(!(c&alphaMask))words[p+2]=0;
  if(!(d&alphaMask))words[p+3]=0;
  if(!(e&alphaMask))words[p+4]=0;
  if(!(f&alphaMask))words[p+5]=0;
  if(!(g&alphaMask))words[p+6]=0;
  if(!(k&alphaMask))words[p+7]=0;
 }
 for(;p<end;p++)if(!(words[p]!&alphaMask))words[p]=0;
}

// The caller owns the cropped image. Most rectangle selections have an
// entirely solid interior, even when their four sides are antialiased.
// Verify the actual mask before writing anything: an old rectangle can
// contain a hole after selection subtraction or a feather operation.
export function* maskRectangle(image:Uint8ClampedArray,mask:MaskData,area:TileCaptureArea){
 const {x,y,width:w,height:h}=area,{alpha,width:stride}=mask;
 if(![x,y,w,h,stride,mask.height].every(Number.isSafeInteger)||
    !(image instanceof Uint8ClampedArray)||!(alpha instanceof Uint8Array)||
    w<3||h<3||w*h<=16384||w*h>64_000_000||image.length!==w*h*4||
    x<0||y<0||x+w>stride||y+h>mask.height||alpha.length!==stride*mask.height||
    image.byteOffset||image.buffer.byteLength!==image.length||
    !(image.buffer instanceof ArrayBuffer)||alpha.buffer===image.buffer||alpha.byteOffset%4)return false;
 const groups=new Uint32Array(alpha.buffer,alpha.byteOffset,alpha.length>>>2);
 let budget=262144;
 for(let row=y+1;row<y+h-1;row++){
  let q=row*stride+x+1;
  const end=q+w-2;
  while(q<end&&(q&3))if(alpha[q++]!==255)return false;
  for(;q+16<=end;q+=16){
   const j=q>>>2;
   if((groups[j]!&groups[j+1]!&groups[j+2]!&groups[j+3]!)!==-1)return false;
  }
  while(q<end)if(alpha[q++]!==255)return false;
  budget-=w;
  if(budget<=0){yield;budget=262144;}
 }
 // A fully selected transparent pixel still loses its hidden RGB in
 // a clipboard copy. Clear those words without creating a second image
 // or allocating and transferring a full 3000–4000px selection mask.
 const words=new Uint32Array(image.buffer);
 for(let p=0;p<words.length;p+=65536){
  yield;
  clearTransparent(words,p,Math.min(words.length,p+65536));
 }
 const edge=(pixel:number,q:number)=>{
  const at=pixel*4+3,amount=Math.round(image[at]!*alpha[q]!/255);
  if(amount)image[at]=amount;
  else words[pixel]=0;
 };
 for(let i=0;i<w;i++){
  edge(i,y*stride+x+i);
  edge((h-1)*w+i,(y+h-1)*stride+x+i);
 }
 for(let i=1;i<h-1;i++){
  edge(i*w,(y+i)*stride+x);
  edge(i*w+w-1,(y+i)*stride+x+w-1);
 }
 return true;
}
