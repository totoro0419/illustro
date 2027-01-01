// Each 128px tile stores only changed spans: start, end, original RGBA,
// displayed RGBA. The display word is a guard against subsequent raster edits.
export type FillInk=Readonly<{centers?:readonly number[];excluded?:boolean;image?:"paper"|"transparent"|"color";width:number;height:number;tiles:Readonly<Record<string,readonly number[]>>}>;
export function readInk(value:unknown):FillInk|null{
 if(value==null)return null;
 const {width,height,tiles,image,excluded,centers}=value as FillInk;
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<=0||height<=0||!tiles||typeof tiles!=='object'||Array.isArray(tiles))throw Error('Invalid fill ink');
 if(centers!==undefined&&(!Array.isArray(centers)||centers.length>width*height||centers.some(p=>!Number.isSafeInteger(p)||p<0||p>=width*height)))throw Error('Invalid ink centers');
 for(const [key,runs] of Object.entries(tiles)){
  const [x,y]=key.split(',').map(Number);
  if(!/^\d+,\d+$/.test(key)||x!*128>=width||y!*128>=height||!Array.isArray(runs)||runs.length%4||runs.length>65536)throw Error('Invalid fill tile');
  let last=0;
  for(let i=0;i<runs.length;i+=4){
   if(runs[i]!<last||runs[i+1]!<=runs[i]!||runs[i+1]!>16384)throw Error('Invalid fill span');
   for(let j=i;j<i+4;j++)if(!Number.isInteger(runs[j])||runs[j]!<0||runs[j]!>0xffffffff)throw Error('Invalid ink pixel');
   last=runs[i+1]!;
  }
  Object.freeze(runs);
 }
 return Object.freeze({...(centers?{centers:Object.freeze(centers)}:{}),...(excluded===true?{excluded:true}:{}),...(image==="paper"||image==="color"||image==="transparent"?{image}:{}),width,height,tiles:Object.freeze(tiles)});
}
