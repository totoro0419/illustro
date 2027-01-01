import type {FillSettings} from './pixels';
import type {MaskData} from '../selection/mask';
import type {Point} from '../transform/geometry';
import {spans,sampledPath} from './spans';

export function colorMatch(source:Uint8Array,settings:FillSettings){
  const tolerance=settings.tolerance*2.55,limit=3*tolerance*tolerance;
  const alphaTolerance=(settings.alphaTolerance??settings.tolerance)*2.55;
  const words=source.byteOffset%4?null:new Uint32Array(source.buffer,source.byteOffset,source.length>>>2);
  let r=0,g=0,b=0,a=0,word=0;
  return {
    sample(i:number){
      const p=i*4;
      word=words?.[i]??0;
      r=source[p]!;g=source[p+1]!;b=source[p+2]!;a=source[p+3]!;
    },
    hit(i:number){
      if(words&&words[i]===word)return true;
      const p=i*4,alpha=source[p+3]!;
      if(!alpha||!a)return !alpha&&!a||Math.abs(alpha-a)<=alphaTolerance;
      if(Math.abs(alpha-a)>alphaTolerance)return false;
      const x=source[p]!-r,y=source[p+1]!-g,z=source[p+2]!-b;
      const distance=x*x+y*y+z*z;
      // Compare squared integer distances, preserving the previous floating
      // point decision exactly when a colour sits on the tolerance boundary.
      if(!distance)return tolerance>=0;
      return Math.abs(distance-limit)<1e-7?Math.hypot(x,y,z)/Math.sqrt(3)<=tolerance:distance<limit;
    }
  };
}

// A just-accepted colour also accepts every identical RGBA word to its
// right. Consume whole unvisited groups with one write to the visited map.
// A mixed group or a repaired gap resumes ordinary per-pixel testing.
function flatRuns(source:Uint8Array,seen:Uint8Array){
  const words=new Uint32Array(source.buffer,source.byteOffset,source.length>>>2);
  return (start:number,stop:number)=>{
    let p=start;
    const value=words[p-1]!;
    while(p<stop&&(p&7)){
      const flag=1<<(p&7);
      if(words[p]!==value||seen[p>>3]!&flag)return p;
      seen[p>>3]!|=flag;p++;
    }
    while(p+8<=stop&&!seen[p>>3]&&words[p]===value&&words[p+1]===value&&
          words[p+2]===value&&words[p+3]===value&&words[p+4]===value&&
          words[p+5]===value&&words[p+6]===value&&words[p+7]===value){
      seen[p>>3]=255;p+=8;
    }
    return p;
  };
}

export function floodColor(source:Uint8Array,width:number,height:number,settings:FillSettings,points:readonly Point[],
  bridges:Uint8Array|undefined,alpha:Uint8Array|null,run?:(left:number,end:number)=>void,from=0,seen?:Uint8Array){
  const sample=colorMatch(source,settings);
  // A direct paint only needs a visited bit. Dense masks remain available
  // for diagnostics, selection weights, smoothing and destination filters.
  if(!alpha&&!seen)throw Error('塗り範囲の作業領域がありません。');
  const hit=alpha?(i:number)=>!alpha[i]&&!bridges?.[i]&&sample.hit(i)
    :(i:number)=>!(seen![i>>3]!&(1<<(i&7)))&&!bridges?.[i]&&sample.hit(i);
  const write=alpha?(i:number)=>{alpha[i]=255;}:(i:number)=>{seen![i>>3]!|=1<<(i&7);};
  const extend=seen&&!bridges&&!(source.byteOffset&3)?flatRuns(source,seen):undefined;
  const first=points[0];
  if(!first||first.x<0||first.y<0||first.x>=width||first.y>=height)throw Error('キャンバスの中を指定してください。');
  sample.sample(Math.floor(first.y)*width+Math.floor(first.x));
  for(const point of sampledPath(points,from)){
    const x=Math.floor(point.x),y=Math.floor(point.y);
    if(x<0||y<0||x>=width||y>=height)continue;
    const start=y*width+x;
    if(settings.colorGesture==='cross')sample.sample(start);
    if(alpha?alpha[start]:seen![start>>3]!&(1<<(start&7)))continue;
    spans(width,height,start,hit,write,run,extend);
  }
}

type Trace={
  source:Uint8Array;width:number;height:number;key:string;points:readonly Point[];seen:Uint8Array;runs:number[];
};
export type ColorTrace={last?:Trace};

const runWords=128000;
// Full-colour runs always have coverage 255. Pack each sealed rectangle
// into two pixel offsets while waiting for the final transferable buffer.
// The last run stays mutable until its next neighbour fails to merge.
function sealRuns(runs:number[],width:number){
  const packed=new Uint32Array(2*runWords/5);
  for(let i=0,p=0;i<runs.length;i+=5){
    packed[p++]=runs[i+1]!*width+runs[i]!;
    packed[p++]=(runs[i+3]!-1)*width+runs[i+2]!-1;
  }
  runs.length=0;
  return packed;
}

function joinRuns(chunks:Uint32Array[],runs:number[],width:number){
  const out=new Uint32Array(chunks.length*runWords+runs.length);
  let p=0;
  for(const chunk of chunks)for(let i=0;i<chunk.length;i+=2){
    const start=chunk[i]!,extent=chunk[i+1]!;
    out[p++]=start%width;out[p++]=Math.floor(start/width);
    out[p++]=extent%width+1;out[p++]=Math.floor(extent/width)+1;
    out[p++]=255;
  }
  out.set(runs,p);
  return out;
}

// Fuse discovery with packing. Consecutive equal runs form a rectangle,
// so a large flat interior can use paintRuns' uniform reversible tiles.
export function colorFillRuns(source:Uint8Array,width:number,height:number,settings:FillSettings,points:readonly Point[],
  selection:MaskData|null,bridges?:Uint8Array,trace?:ColorTrace){
  if(settings.method!=='color'||selection||settings.edge||settings.antialias||
     settings.condition&&settings.condition!=='all'||settings.colorGesture==='loop'||
     !settings.contiguous&&settings.colorGesture!=='cross')return;
  // A gesture can change from a tap to a crossing or be rewound. Only
  // append to an exact prefix on the same immutable worker image.
  const key=[settings.tolerance,settings.alphaTolerance,settings.colorGesture].join('/');
  const prior=trace?.last;
  const reuse=prior&&!bridges&&prior.source===source&&prior.width===width&&prior.height===height&&prior.key===key&&
    prior.points.length<=points.length&&prior.points.every((p,i)=>p.x===points[i]!.x&&p.y===points[i]!.y);
  const runs=reuse?prior.runs:[],seen=reuse?prior.seen:new Uint8Array(Math.ceil(width*height/8));
  if(trace)delete trace.last;
  let fragmented=false,chunks:Uint32Array[]|undefined;
  floodColor(source,width,height,settings,points,bridges,null,(a,end)=>{
    const x=a%width,y=Math.floor(a/width),w=end-a,last=runs.length-5;
    if(last>=0&&runs[last]===x&&runs[last+2]===w){
      const top=runs[last+1]!,bottom=top+runs[last+3]!;
      if(y===bottom||y+1===top){
        runs[last+1]=Math.min(y,top);runs[last+3]!++;
        return;
      }
    }
    // A noisy preview can contain more runs than pixels in its thumbnail.
    // Fall back to the bounded dense mask rather than building a huge list.
    if(runs.length>=runWords){
      if(trace){fragmented=true;return;}
      (chunks??=[]).push(sealRuns(runs,width));
    }
    runs.push(x,y,w,1,255);
  },reuse?prior.points.length:0,seen);
  if(fragmented)return;
  if(trace&&!bridges&&points.length<=16384)
    trace.last={source,width,height,key,runs,seen,points:points.map(({x,y})=>({x,y}))};
  return chunks?joinRuns(chunks,runs,width):Uint32Array.from(runs);
}
