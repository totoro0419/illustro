// Combine straight-alpha RGBA. Keep the backing pixels independent of a moving paste.
export function pasteOver(top:Uint8ClampedArray,base:Uint8Array,width:number,height:number,w=width,h=height){
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=4*(y*w+x),j=4*(Math.floor((y+.5)*height/h)*width+Math.floor((x+.5)*width/w));
    const a=top[i+3]!,b=base[j+3]!*(1-a/255),sum=a+b;
    if(!b)continue;
    for(let c=0;c<3;c++)top[i+c]=(top[i+c]!*a+base[j+c]!*b)/sum;
    top[i+3]=sum;
  }
  return top;
}
