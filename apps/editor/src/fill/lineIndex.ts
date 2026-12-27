import {localUnderpaint} from './localUnderpaint';
import {PATH_MARK} from './extension';
import {NoFillRegion,fillBoundaries,lineClassifier,sampledPath,type FillSettings} from './pixels';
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
 private bridges=new Set<number>();
 private units=0;
 constructor(readonly width:number,readonly height:number,readonly side=SIDE){
  this.columns=Math.ceil(width/side);
 }
 update(source:Uint8Array,tolerance:number,gap:number,dirty?:readonly number[],occupied?:Set<number>,adaptive=false,extents?:Uint32Array){
  const {width,height,columns,side}=this;
  const rule=lineClassifier(source,width,height,tolerance);
  const key=[rule.key,tolerance,gap,adaptive].join('/');
  // Gap ranking has a global 4096-candidate limit. Preserve its exact ordering.
  // The first sparse transfer is an exact map of nonzero source tiles.
  // The adaptive closer can add ink in a previously empty tile, so include
  // all accepted bridge paths *after* the global ranking, before splitting.
  const sparse=occupied&&adaptive?{occupied,side,extents}:undefined;
  const repairs=gap?fillBoundaries(source,width,height,tolerance,gap,[],adaptive,sparse):null;
  let nonempty=gap&&!adaptive?undefined:occupied;
  const bridges=new Set<number>();
  let exact=true;
  if(adaptive&&repairs){
   for(const candidate of repairs.candidates){
    if(!candidate.path){exact=false;nonempty=undefined;break;}
    for(const {x,y} of candidate.path)bridges.add(Math.floor(y/side)*columns+Math.floor(x/side));
   }
   if(nonempty&&bridges.size)nonempty=new Set([...nonempty,...bridges]);
  }
  const count=columns*Math.ceil(height/side);
  // A distant edit can invalidate a bridge via global contour connectivity
  // or the candidate budget. Always rank again, then relabel only edited
  // tiles and both sets of bridge tiles. Reconnect all components below.
  const changes=dirty&&exact&&key===this.key&&(!gap||adaptive)
    ?[...new Set([...dirty,...this.bridges,...bridges])]
    :Array.from({length:count},(_,i)=>i);
  this.bridges=bridges;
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
    this.split(x,y,w,h,rule.ink,repairs?.walls);
   this.tiles[k]=tile;
   for(const p of tile.parts)this.units+=p.rects.length+64;
   if(this.units>8_000_000)throw new RangeError('fragmented line index');
  }
  const full=changes.length===count&&!dirty;
  for(const k of changes){
   const tile=this.tiles[k]!,{x,y,w,h}=tile;
   for(const dx of [-1,1]){
    if(full&&dx===1)continue;
    const other=this.tiles[k+dx];
    if(!other||other.y!==y)continue;
    // A label-free tile is either all wall or one uniform component.
    // One contact represents the entire shared side of two such tiles.
    if(!tile.labels&&!other.labels){link(tile.parts[0],other.parts[0]);continue;}
    const a=dx<0?x:x+w-1;
    for(let j=y;j<y+h;j++)link(local(tile,a,j),local(other,a+dx,j));
   }
   for(const dy of [-1,1]){
    if(full&&dy===1)continue;
    const other=this.tiles[k+dy*columns];
    if(!other)continue;
    if(!tile.labels&&!other.labels){link(tile.parts[0],other.parts[0]);continue;}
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
  this.bases.clear();this.complete=false;this.localUnits=0;
  this.key=exact?key:'';
  return changes.length;
 }
 // Grow all islands simultaneously into the ink. Only the underpaint
 // receives these spans. Hit tests and gap detection keep the original walls.
 private source?:Uint8Array;
 private bases=new Map<Region,Runs>();
 private complete=false;
 private localUnits=0;
 underpaint(selected:Set<Region>,runs:Runs):Runs{
  if(!selected.size)return runs;
  if(!this.complete)for(const r of selected){
   if(this.bases.has(r))continue;
   const exact=selected.size<=4&&this.localUnits<500000&&this.source?localUnderpaint(this,r,this.source):undefined;
   if(exact){
    this.localUnits+=exact.length+64;
    this.bases.set(r,exact);
   }else{
    this.bases=this.assignWalls();
    this.complete=true;
    break;
   }
  }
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
  const {tiles,side,columns}=this,cells=side*side;
  // Region IDs are dense. Reserve one bit for a queued pixel or a label
  // assigned in the current wave. Blank tiles allocate no ownership plane.
  const Plane=this.regions.length<0x8000?Uint16Array:Uint32Array;
  const flag=Plane.BYTES_PER_ELEMENT===2?0x8000:0x80000000;
  const planes=tiles.map(t=>{
   if(t.parts.length===1&&t.parts[0]!.area===t.w*t.h)return;
   const ids=new Plane(cells);
   if(t.labels){
    const labels=Uint32Array.from([0,...t.parts.map(p=>p.region.id)]);
    for(let v=0;v<t.h;v++)for(let u=0;u<t.w;u++)ids[v*side+u]=labels[t.labels[v*t.w+u]!]!;
   }
   return ids;
  });
  const prior=(a:number)=>a<flag?a:0;
  const edge=(k:number,p:number)=>prior(planes[k]?.[p]??tiles[k]?.parts[0]?.region.id??0);
  // Prefer left, right, above, below exactly as in the global grid. Only
  // boundary slots need a second plane lookup.
  const nearest=(k:number,p:number)=>{
   const ids=planes[k]!,t=tiles[k]!,u=p%side;
   return (u?prior(ids[p-1]!):t.x&&edge(k-1,p+side-1))||
    (u+1<t.w?prior(ids[p+1]!):u+1===side&&t.x+side<this.width?edge(k+1,p-side+1):0)||
    (p>=side?prior(ids[p-side]!):edge(k-columns,p+cells-side))||
    (p+side<cells?prior(ids[p+side]!):edge(k+columns,p-cells+side));
  };
  let front:number[]=[],next:number[]=[],delay=true;
  const deferred:number[]=[];
  const queue=(k:number,p:number)=>{
   const ids=planes[k];
   if(!ids||ids[p])return;
   ids[p]=flag;
   const t=tiles[k]!,q=(t.y+Math.floor(p/side))*this.width+t.x+p%side;
   const ink=this.source;
   if(delay&&ink&&ink[q*4]===PATH_MARK&&!ink[q*4+1]&&!ink[q*4+2])deferred.push(k*cells+p);
   else next.push(k*cells+p);
  };
  for(let k=0;k<tiles.length;k++){
   const ids=planes[k];if(!ids)continue;
   const t=tiles[k]!;
   for(let v=0;v<t.h;v++)for(let u=0;u<t.w;u++){
    const p=v*side+u;
    if(!ids[p]&&nearest(k,p))queue(k,p);
   }
  }
  // Each pixel is queued once, including pixels reached from several
  // neighbours. Distribute recorded centre lines only after both sides have
  // expanded. Never read a new label from the same wave.
  while(next.length||delay){
   if(!next.length){delay=false;next=deferred;}
   front=next;next=[];
   for(const n of front){
    const k=Math.floor(n/cells),p=n%cells,u=p%side,t=tiles[k]!;
    planes[k]![p]=flag+nearest(k,p);
    if(u)queue(k,p-1);
    else if(t.x)queue(k-1,p+side-1);
    if(u+1<t.w)queue(k,p+1);
    else if(u+1===side&&t.x+side<this.width)queue(k+1,p-side+1);
    if(p>=side)queue(k,p-side);
    else queue(k-columns,p+cells-side);
    if(p+side<t.h*side)queue(k,p+side);
    else if(t.h===side)queue(k+columns,p-cells+side);
   }
   for(const n of front)planes[Math.floor(n/cells)]![n%cells]!-=flag;
  }
  const lists=new Map<Region,number[]>();
  for(let k=0;k<tiles.length;k++){
   const ids=planes[k];if(!ids)continue;
   const t=tiles[k]!;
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
 private split(x:number,y:number,w:number,h:number,ink:(i:number)=>number,walls?:Uint8Array):Tile{
  const W=this.width,H=this.height;
  const labels=new Uint16Array(w*h);
  // Label maximal horizontal runs, joining only overlaps on adjacent rows.
  const parent=[0],runs:number[]=[];
  function root(n:number){
   while(parent[n]!==n){parent[n]=parent[parent[n]!]!;n=parent[n]!;}
   return n;
  }
  let rowStart=0;
  for(let v=0;v<h;v++){
   const offset=(v+y)*W+x,previousEnd=runs.length;
   const row=walls?.subarray(offset,offset+w);
   for(let u=0;u<w;){
    let start=u;
    if(row){
     start=row.indexOf(0,u);
     if(start<0)break;
     const stop=row.indexOf(1,start+1);
     u=stop<0?w:stop;
    }else{
     if(ink(offset+u)){u++;continue;}
     u++;
     while(u<w&&!ink(offset+u))u++;
    }
    let id=0;
    // Merge the two sorted lists of spans. Wide interiors cost one
    // comparison per run, independent of the number of pixels above it.
    while(rowStart<previousEnd&&runs[rowStart]!+runs[rowStart+2]!<=start)rowStart+=4;
    for(let i=rowStart;i<previousEnd&&runs[i]!<u;i+=4){
     const a=runs[i+3]!;
     if(a===id)continue;
     const r=root(a);
     if(!id)id=r;
     else if(id!==r)parent[r]=id;
    }
    if(!id){id=parent.length;parent.push(id);}
    runs.push(start,v,u-start,id);
   }
   rowStart=previousEnd;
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
   labels.fill(id,v*w+u,v*w+u+len);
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
  if(!selected.size)throw new NoFillRegion();
  return {selected,partial:undefined};
 }
}
