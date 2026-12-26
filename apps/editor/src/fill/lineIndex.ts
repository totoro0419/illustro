import {PATH_MARK} from './extension';
import {fillBoundaries,lineClassifier,sampledPath,type FillSettings} from './pixels';
import type {Point} from '../transform/geometry';
import {insideLoop} from './loopRuns';

// Packed rectangles [x, y, width, height, coverage]. A run is a one-row rectangle.
export type Runs=Uint32Array;
export const SIDE=256;
export {PATH_MARK};
type Part={rects:Runs;area:number;outside:boolean;first:number;edges:Set<Part>;region:Region};
export type Region={parts:Part[];area:number;outside:boolean;first:number;id:number;left:number;top:number;right:number;bottom:number};
type Tile={x:number;y:number;w:number;h:number;labels:Uint8Array|Uint16Array|null;parts:Part[]};
function local(tile:Tile,x:number,y:number){
 return tile.parts[tile.labels?tile.labels[(y-tile.y)*tile.w+x-tile.x]!-1:0];
}
function link(a:Part|undefined,b:Part|undefined){
 if(a&&b){a.edges.add(b);b.edges.add(a);}
}
// Restart connectivity from local components after removing stale links. No
// persistent union-find: closing a one-pixel door may split the entire canvas.
export class LineIndex{
 private tiles:Tile[]=[];
 readonly columns:number;
 regions:Region[]=[];
 private key='';
 private units=0;
 constructor(readonly width:number,readonly height:number,readonly side=SIDE){
  this.columns=Math.ceil(width/side);
 }
 update(source:Uint8Array,tolerance:number,gap:number,dirty?:readonly number[],occupied?:Set<number>,adaptive=false){
  const {width,height,columns,side}=this;
  const rule=lineClassifier(source,width,height,tolerance);
  const key=[rule.key,tolerance,gap].join('/');
  // Gap ranking has a global 4096-candidate limit. Preserve its exact ordering.
  // The first sparse transfer is an exact map of nonzero source tiles.
  // The adaptive closer can add ink in a previously empty tile, so include
  // all accepted bridge paths *after* the global ranking, before splitting.
  const sparse=occupied&&adaptive?{occupied,side}:undefined;
  const repairs=gap?fillBoundaries(source,width,height,tolerance,gap,[],adaptive,sparse):null;
  let nonempty=gap&&!adaptive?undefined:occupied;
  if(nonempty&&repairs?.candidates.length){
   nonempty=new Set(nonempty);
   for(const candidate of repairs.candidates){
    if(!candidate.path){nonempty=undefined;break;}
    for(const {x,y} of candidate.path)nonempty.add(Math.floor(y/side)*columns+Math.floor(x/side));
   }
  }
  const ink=repairs?(i:number)=>repairs.walls[i]!:rule.ink;
  const count=columns*Math.ceil(height/side);
  const changes=dirty&&key===this.key&&!gap?dirty:Array.from({length:count},(_,i)=>i);
  if(!changes.length)return 0;
  for(const k of changes){
   const old=this.tiles[k];
   if(old)for(const part of old.parts){
    this.units-=part.rects.length+64;
    for(const other of part.edges)other.edges.delete(part);
   }
   const x=k%columns*side,y=Math.floor(k/columns)*side;
   const w=Math.min(side,width-x),h=Math.min(side,height-y);
   const empty=nonempty&&!nonempty.has(k);
   const tile:Tile=empty?{x,y,w,h,labels:null,parts:[{region:null!,edges:new Set(),area:w*h,
    first:y*width+x,outside:!x||!y||x+w===width||y+h===height,rects:Uint32Array.of(x,y,w,h,255)}]}:
    this.split(x,y,w,h,ink);
   this.tiles[k]=tile;
   for(const p of tile.parts)this.units+=p.rects.length+64;
   if(this.units>8_000_000)throw new RangeError('fragmented line index');
  }
  for(const k of changes){
   const tile=this.tiles[k]!,{x,y,w,h}=tile;
   for(const dx of [-1,1]){
    const other=this.tiles[k+dx];
    if(!other||other.y!==y)continue;
    const a=dx<0?x:x+w-1;
    for(let j=y;j<y+h;j++)link(local(tile,a,j),local(other,a+dx,j));
   }
   for(const dy of [-1,1]){
    const other=this.tiles[k+dy*columns];
    if(!other)continue;
    const b=dy<0?y:y+h-1;
    for(let i=x;i<x+w;i++)link(local(tile,i,b),local(other,i,b+dy));
   }
  }
  const seen=new Set<Part>(),regions:Region[]=[];
  for(const tile of this.tiles)for(const seed of tile.parts){
   if(seen.has(seed))continue;
   const group:Region={id:0,parts:[seed],first:seed.first,outside:false,area:0,left:width,top:height,right:0,bottom:0};
   seen.add(seed);
   for(const p of group.parts){
    p.region=group;group.area+=p.area;group.outside||=p.outside;
    group.first=Math.min(group.first,p.first);
    const r=p.rects;
    for(let i=0;i<r.length;i+=5){
     group.left=Math.min(group.left,r[i]!);group.top=Math.min(group.top,r[i+1]!);
     group.right=Math.max(group.right,r[i]!+r[i+2]!);group.bottom=Math.max(group.bottom,r[i+1]!+r[i+3]!);
    }
    for(const n of p.edges)if(!seen.has(n)){seen.add(n);group.parts.push(n);}
   }
   regions.push(group);
  }
  this.regions=regions.sort((a,b)=>a.first-b.first);
  regions.forEach((r,i)=>r.id=i+1);
  this.source=source;
  this.bases=undefined;
  this.key=key;
  return changes.length;
 }
 // Grow all islands simultaneously into the ink. Only the underpaint
 // receives these spans. Hit tests and gap detection keep the original walls.
 private source?:Uint8Array;
 private bases:Map<Region,Runs>|undefined;
 underpaint(selected:Set<Region>,runs:Runs):Runs{
  if(!selected.size)return runs;
  if(!this.bases)this.bases=this.assignWalls();
  let length=runs.length;
  for(const r of selected)length+=this.bases.get(r)?.length??0;
  if(length===runs.length)return runs;
  const out=new Uint32Array(length);
  out.set(runs);let at=runs.length;
  for(const r of selected){
   const more=this.bases.get(r);
   if(more){out.set(more,at);at+=more.length;}
  }
  return out;
 }
 private assignWalls(){
  const w=this.width,h=this.height,owners=new Map<number,Uint32Array>(),lists=new Map<Region,number[]>();
  const side=this.side,columns=this.columns;
  // Allocate labels only in tiles containing actual boundaries.
  const key=(x:number,y:number)=>Math.floor(y/side)*columns+Math.floor(x/side);
  const slot=(x:number,y:number)=>y%side*side+x%side;
  const get=(x:number,y:number)=>x<0||y<0||x>=w||y>=h?0:owners.get(key(x,y))?.[slot(x,y)]??this.at(x,y)?.id??0;
  let front:number[]=[];
  for(const t of this.tiles){
   if(t.parts.length===1&&t.parts[0]!.area===t.w*t.h)continue;
   const ids=new Uint32Array(side*side);
   owners.set(key(t.x,t.y),ids);
   if(!t.labels)continue; // This whole tile consists of boundary pixels.
   const labels=Uint32Array.from([0,...t.parts.map(p=>p.region.id)]);
   for(let v=0;v<t.h;v++)for(let u=0;u<t.w;u++)
    ids[v*side+u]=labels[t.labels[v*t.w+u]!]!;
  }
  const nearest=(x:number,y:number)=>get(x-1,y)||get(x+1,y)||get(x,y-1)||get(x,y+1);
  for(const [k,ids] of owners){
   const t=this.tiles[k]!;
   for(let v=0;v<t.h;v++)for(let u=0;u<t.w;u++){
    if(!ids[v*side+u]&&nearest(t.x+u,t.y+v))front.push((t.y+v)*w+t.x+u);
   }
  }
  const prior=(x:number,y:number)=>{const id=get(x,y);return id<0x80000000?id:0;};
  // First grow from either side up to the recorded path. Only then
  // distribute the path pixels and any unreachable pockets.
  let delay=true;
  const deferred=new Set<number>();
  while(front.length){
   const next:number[]=[];
   for(const p of front){
    const x=p%w,y=Math.floor(p/w),ids=owners.get(key(x,y))!;
    if(ids[slot(x,y)])continue;
    if(delay&&this.source?.[p*4]===PATH_MARK&&!this.source[p*4+1]&&!this.source[p*4+2]){deferred.add(p);continue;}
    // Ignore labels assigned in the current wave, so fill order never
    // determines which side owns a tie.
    const id=prior(x-1,y)||prior(x+1,y)||prior(x,y-1)||prior(x,y+1);
    if(!id)continue;
    ids[slot(x,y)]=id+0x80000000;
    if(x&&!get(x-1,y))next.push(p-1);
    if(x+1<w&&!get(x+1,y))next.push(p+1);
    if(y&&!get(x,y-1))next.push(p-w);
    if(y+1<h&&!get(x,y+1))next.push(p+w);
   }
   for(const p of front){
    const x=p%w,y=Math.floor(p/w);
    owners.get(key(x,y))![slot(x,y)]!&=0x7fffffff;
   }
   if(!next.length&&delay){delay=false;front=[...deferred];}
   else front=next;
  }
  for(const [k,ids] of owners){
   const t=this.tiles[k]!;
   for(let v=0;v<t.h;v++)for(let u=0;u<t.w;){
    const id=ids[v*side+u]!;
    if(!id||t.labels?.[v*t.w+u]){u++;continue;}
    const start=u++;
    while(u<t.w&&ids[v*side+u]===id&&!t.labels?.[v*t.w+u])u++;
    const r=this.regions[id-1]!;
    let list=lists.get(r);if(!list)lists.set(r,list=[]);
    list.push(t.x+start,t.y+v,u-start,1,255);
   }
  }
  const result=new Map<Region,Runs>();
  for(const [r,list] of lists)result.set(r,Uint32Array.from(list));
  return result;
 }
 private split(x:number,y:number,w:number,h:number,ink:(i:number)=>number):Tile{
  const W=this.width,H=this.height;
  const labels=new Uint16Array(w*h);
  // Label maximal horizontal runs, joining only overlaps on adjacent rows.
  const parent=[0],runs:number[]=[];
  function root(n:number){
   while(parent[n]!==n){parent[n]=parent[parent[n]!]!;n=parent[n]!;}
   return n;
  }
  for(let v=0;v<h;v++){
   const offset=(v+y)*W+x;
   for(let u=0;u<w;){
    if(ink(offset+u)){u++;continue;}
    const start=u++;
    while(u<w&&!ink(offset+u))u++;
    let id=0;
    if(v)for(let i=(v-1)*w+start,end=(v-1)*w+u;i<end;i++){
     const a=labels[i]!;
     if(!a||a===id)continue;
     const r=root(a);
     if(!id)id=r;
     else if(id!==r)parent[r]=id;
    }
    if(!id){id=parent.length;parent.push(id);}
    labels.fill(id,v*w+start,v*w+u);
    runs.push(start,v,u-start,id);
   }
  }
  const ids=new Map<number,number>(),lists:number[][]=[],parts:Part[]=[];
  for(let i=0;i<runs.length;i+=4){
   const u=runs[i]!,v=runs[i+1]!,len=runs[i+2]!,r=root(runs[i+3]!);
   let id=ids.get(r);
   if(!id){
    id=parts.length+1;ids.set(r,id);lists.push([]);
    parts.push({area:0,first:(y+v)*W+x+u,outside:false,edges:new Set(),rects:new Uint32Array(),region:null!});
   }
   const p=parts[id-1]!,list=lists[id-1]!,last=list.length-5;
   p.area+=len;p.outside||=!((x+u)&&(y+v))||x+u+len===W||y+v+1===H;
   if(last>=0&&list[last]===x+u&&list[last+2]===len&&list[last+1]!+list[last+3]! ===y+v)list[last+3]!++;
   else list.push(x+u,y+v,len,1,255);
   if(id!==runs[i+3])labels.fill(id,v*w+u,v*w+u+len);
  }
  parts.forEach((p,i)=>p.rects=Uint32Array.from(lists[i]!));
  return {x,y,w,h,parts,labels:!parts.length||parts[0]?.area===w*h?null:parts.length<256?new Uint8Array(labels):labels};
 }
 at(x:number,y:number){
  if(x<0||y<0||x>=this.width||y>=this.height)return;
  return local(this.tiles[Math.floor(y/this.side)*this.columns+Math.floor(x/this.side)]!,x,y)?.region;
 }
 select(s:FillSettings,points:readonly Point[]){
  if(s.method==='lasso-closed')return insideLoop(this,points,s);
  const selected=new Set<Region>(),excluded=new Set(s.excluded);
  const add=(r?:Region)=>{if(r&&!(s.closedOnly&&r.outside)&&!excluded.has(r.id))selected.add(r);};
  for(const id of s.included??[])add(this.regions[id-1]);
  const radius=Math.max(0,Math.min(12,Math.round((s.traceWidth??1)/2-.5)));
  for(const p of sampledPath(points))for(let y=-radius;y<=radius;y++)for(let x=-radius;x<=radius;x++)
   if(x*x+y*y<=radius*radius)add(this.at(Math.floor(p.x+x),Math.floor(p.y+y)));
  if(!selected.size)throw Error('塗れる領域がありません。線の上や開いた領域を避けてください。');
  return {selected,partial:undefined};
 }
}
