// Native-endian signed bitmask for the fourth byte of an RGBA word.
export const alphaMask=new Int32Array(Uint8Array.of(0,0,0,255).buffer)[0]!;

// Copy and cut are complementary. Process four mask bytes together in
// hard interiors/exteriors. Hidden RGB must still be cleared at zero alpha.
export function applyMask(image:Uint8ClampedArray,mask:Uint8Array,copy:boolean){
  const pixels=image.byteOffset%4?null:new Uint32Array(image.buffer,image.byteOffset,mask.length);
  const groups=mask.byteOffset%4?null:new Uint32Array(mask.buffer,mask.byteOffset,mask.length>>>2);
  const keep=copy?0xffffffff:0,erase=copy?0:0xffffffff;
  const scalar=(start:number,end:number)=>{
    for(let p=start;p<end;p++){
      const m=copy?mask[p]!:255-mask[p]!,i=p*4;
      if(m===255&&image[i+3])continue;
      const a=m?Math.round(image[i+3]!*m/255):0;
      if(!a&&pixels){pixels[p]=0;continue;}
      if(!a)image[i]=image[i+1]=image[i+2]=0;
      image[i+3]=a;
    }
  };
  if(!pixels||!groups)return scalar(0,mask.length);
  for(let k=0;k<groups.length;k++){
    const m=groups[k],p=k*4;
    if(m===erase){
      pixels[p]=pixels[p+1]=pixels[p+2]=pixels[p+3]=0;
    }else if(m===keep){
      const a=pixels[p]!,b=pixels[p+1]!,c=pixels[p+2]!,d=pixels[p+3]!;
      if((a&b&c&d&alphaMask)||!(a|b|c|d))continue;
      if(!(a&alphaMask))pixels[p]=0;
      if(!(b&alphaMask))pixels[p+1]=0;
      if(!(c&alphaMask))pixels[p+2]=0;
      if(!(d&alphaMask))pixels[p+3]=0;
    }else{
      for(let j=p;j<p+4;j++){
        const i=4*j,a=Math.round(image[i+3]!*(copy?mask[j]!:255-mask[j]!)/255);
        if(a)image[i+3]=a;
        else pixels[j]=0;
      }
    }
  }
  scalar(groups.length*4,mask.length);
}
