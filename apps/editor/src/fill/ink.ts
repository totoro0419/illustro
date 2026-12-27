import {sparseInput} from './footprint';
import type {FillInk} from '@illustro/core';
import type {Delta} from './paintRuns';

const side=128;
const words=(a:Uint8Array)=>new Uint32Array(a.buffer,a.byteOffset,a.byteLength/4);
const origin=(key:string)=>key.split(',').map(n=>Number(n)*side) as [number,number];

// A changed pixel (e.g. an eraser or a new stroke) supersedes its old pair.
export function originalInk(image:Uint8Array,width:number,height:number,state?:FillInk|null){
 if(!state||state.width!==width||state.height!==height)return image;
 const ink=image.slice(),out=words(ink);
 for(const [key,runs] of Object.entries(state.tiles)){
  const [x,y]=origin(key);
  for(let i=0;i<runs.length;i+=4){
   const original=runs[i+2]!,shown=runs[i+3]!;
   for(let j=runs[i]!;j<runs[i+1]!;j++){
    const u=x+(j&127),p=(y+(j>>7))*width+u;
    if(u<width&&out[p]===shown)out[p]=original;
   }
  }
 }
 return ink;
}

// Straight RGBA, including RGB under zero alpha. A single word is enough
// for the entire block only when every in-bounds pixel really is identical.
export function constantInk(words:Uint32Array,width:number,x:number,y:number){
 const value=words[y*width+x]!;
 for(let j=0;j<side;j++){
  const p=(y+j)*width+x;
  for(let k=p;k<p+side;k++)if(words[k]!==value)return;
 }
 return value;
}

export function rememberInk(ink:Uint8Array,width:number,height:number,delta:Delta,state?:FillInk|null):FillInk{
 const tiles={...((state?.width===width&&state.height===height)?state.tiles:{})};
 const src=words(ink),live=sparseInput(ink,width,height),cols=Math.ceil(width/side);
 const emptyRuns=new Map<string,readonly number[]>();
 for(const [index,tile] of delta.next.entries()){
  if(tile===delta.previous[index])continue;
  const [x,y]=origin(tile.key),shown=words(tile.pixels),runs:number[]=[];
  const blank=live&&!live.has(y/side*cols+x/side);
  if(blank&&tile.solid!==undefined){
   const w=Math.min(side,width-x),h=Math.min(side,height-y);
   if(!tile.solid){delete tiles[tile.key];continue;}
   const name=w+','+h+','+tile.solid;
   let span=emptyRuns.get(name);
   if(!span){
    if(w===side)runs.push(0,side*h,0,tile.solid);
    else for(let j=0;j<h;j++)runs.push(j*side,j*side+w,0,tile.solid);
    span=Object.freeze(runs);
    if(emptyRuns.size<16)emptyRuns.set(name,span);
   }
   tiles[tile.key]=span;
   continue;
  }
  // Uniform interiors are one reversible interval, including recolouring
  // an earlier fill. Never infer the original line from the displayed paint.
  if(tile.solid!==undefined&&x+side<=width&&y+side<=height){
   const a=constantInk(src,width,x,y);
   if(a!==undefined){
    if(a===tile.solid)delete tiles[tile.key];
    else tiles[tile.key]=Object.freeze([0,side*side,a,tile.solid]);
    continue;
   }
  }
  for(let v=0;v<side&&y+v<height;v++)for(let u=0;u<side&&x+u<width;u++){
   const j=v*side+u,a=src[(y+v)*width+x+u]!,b=shown[j]!;
   if(a===b)continue;
   const n=runs.length;
   if(n&&runs[n-3]===j&&runs[n-2]===a&&runs[n-1]===b)runs[n-3]=j+1;
   else runs.push(j,j+1,a,b);
  }
  if(runs.length)tiles[tile.key]=Object.freeze(runs);
  else delete tiles[tile.key];
 }
 return Object.freeze({...(state?.image?{image:state.image}:{}),...(state?.excluded?{excluded:true}:{}),width,height,tiles:Object.freeze(tiles)});
}

// Blend the previous display toward (original ink OVER new opaque base).
// This keeps ink alpha constant, including repeated translucent fills.
export function underInk(out:Uint8ClampedArray,p:number,ink:Uint8Array,q:number,rgb:readonly number[],amount:number){
 const line=ink[q+3]!/255,prior=out[p+3]!/255*(1-amount),alpha=amount+prior;
 if(!alpha)return;
 for(let c=0;c<3;c++)out[p+c]=(prior*out[p+c]!+amount*(line*ink[q+c]!+(1-line)*rgb[c]!))/alpha;
 out[p+3]=alpha*255;
}
