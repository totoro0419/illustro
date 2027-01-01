// Suggest an initial mode once, without changing imported pixels.
export function imageKind(pixels:Uint8ClampedArray){
 let count=0,clear=0,white=0,ink=0;
 const hues=new Set<number>();
 const step=4*Math.max(1,Math.floor(pixels.length/4/8191));
 for(let p=0;p<pixels.length;p+=step){
  count++;
  const r=pixels[p]!,g=pixels[p+1]!,b=pixels[p+2]!;
  if(!pixels[p+3])clear++;
  else if(Math.min(r,g,b)>245)white++;
  else {ink++;hues.add((r>>5)*64+(g>>5)*8+(b>>5));}
 }
 if(ink&&hues.size<=32){
  if(white>count*.45)return 'paper';
  if(clear>count*.45)return 'transparent';
 }
 return 'color';
}

export function removePaper(pixels:Uint8Array){
 const out=new Uint8ClampedArray(pixels.length);
 for(let p=0;p<pixels.length;p+=4){
  const background=Math.min(pixels[p]!,pixels[p+1]!,pixels[p+2]!);
  if(background===255)continue;
  const a=1-background/255;
  for(let c=0;c<3;c++)out[p+c]=(pixels[p+c]!-background)/a;
  out[p+3]=pixels[p+3]!*a;
 }
 return out;
}
