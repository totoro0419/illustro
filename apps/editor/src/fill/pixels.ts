import {splitEight} from '../interaction/route';
import {extendContours} from './extension';
import {spans} from './spans';
import type {ColorHint,RegionWalls} from '@illustro/core';
import {combineSelection,growOrShrink,rasterizeSelection,type MaskData} from '../selection/mask';
import type {Point} from '../transform/geometry';

export class NoFillRegion extends Error{
  constructor(){super('塗れる領域がありません。線の上や開いた領域を避けてください。');}
}

export type FillSettings=Readonly<{
  autoGap?:boolean;underpaint?:boolean;colorGesture?:'single'|'cross'|'loop';emptyLoopAsShape?:boolean;method:'color'|'line'|'lasso'|'lasso-closed';tolerance:number;gap:number;opacity:number;color:string;
  erase:boolean;contiguous:boolean;closedOnly:boolean;
  edge?:number;edgeShape?:'square'|'round';traceWidth?:number;condition?:'all'|'transparent'|'color';
  alphaTolerance?:number;matchColor?:string;antialias?:boolean;excluded?:readonly number[];included?:readonly number[];
}>;
/** No active selection means unrestricted painting, not an explicit empty selection. */
export function intersectFillMasks(selection:MaskData|null,targetMask:MaskData|null):MaskData|null{
  return !selection?targetMask:!targetMask?selection:combineSelection(selection,targetMask,'intersect');
}
export type Walls=RegionWalls;
export type GapCandidate=Readonly<{from:Point;to:Point;length:number;path?:readonly Point[];kind?:'tips'|'edge'|'junction'|'near';review?:'automatic'|'likely'|'confirm'}>;
export type RegionGraph=Readonly<{
  width:number;height:number;walls:Uint8Array;bridges:Uint8Array;labels:Uint32Array|Uint16Array|Uint8Array;external:Uint8Array;count:number;
  candidates:readonly GapCandidate[];
  neighborOffsets:Uint32Array;neighbors:Uint32Array;depth:Int32Array;anchors:Uint32Array;hasInk:boolean;
}>;

const limit=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
export function regionTopology(labels:RegionGraph['labels'],width:number,height:number,external:Uint8Array){
  // Consecutive labels separated by a wall share a boundary. Label 0 is
  // outside the canvas and accounts for strokes touching the canvas edge.
  const contacts=new Map<number,Set<number>>();
  const link=(a:number,b:number)=>{
    if(a===b)return;
    const first=contacts.get(a)??new Set<number>(),second=contacts.get(b)??new Set<number>();
    first.add(b);second.add(a);contacts.set(a,first);contacts.set(b,second);
  };
  const scan=(start:number,skip:number,length:number)=>{
    // Only regions actually touching the canvas edge contact region 0.
    // A wall-separated interior region must not be treated as outside.
    let previous=0,betweenWalls=false;
    for(let i=0;i<length;i++){
      const current=labels[start+i*skip]!;
      if(!current){betweenWalls=true;continue;}
      if(i===0)link(0,current);
      if(previous&&current!==previous&&betweenWalls)link(previous,current);
      previous=current;betweenWalls=false;
    }
    const last=labels[start+(length-1)*skip]!;
    if(last)link(last,0);
  };
  for(let y=0;y<height;y++)scan(y*width,1,width);
  for(let x=0;x<width;x++)scan(x,width,height);
  const neighborOffsets=new Uint32Array(external.length+1);
  for(let id=0;id<external.length;id++)neighborOffsets[id+1]=neighborOffsets[id]!+(contacts.get(id)?.size??0);
  const neighbors=new Uint32Array(neighborOffsets[external.length]!);
  for(const [id,values] of contacts)neighbors.set([...values].sort((a,b)=>a-b),neighborOffsets[id]!);
  const depth=new Int32Array(external.length).fill(-1),queue=new Uint32Array(depth.length);
  let next=0,tail=0;
  depth[0]=0;queue[tail++]=0;
  for(let id=1;id<external.length;id++)if(external[id]){depth[id]=0;queue[tail++]=id;}
  while(next<tail){
    const id=queue[next++]!;
    for(let i=neighborOffsets[id]!;i<neighborOffsets[id+1]!;i++){
      const other=neighbors[i]!;
      if(depth[other]!>=0)continue;
      depth[other]=depth[id]!+1;queue[tail++]=other;
    }
  }
  return {neighborOffsets,neighbors,depth};
}

export function lineClassifier(source:Uint8Array,width:number,height:number,tolerance:number){
  const count=width*height;
  if(!Number.isSafeInteger(count)||width<1||height<1||source.length<count*4)
    throw Error('線画の画像サイズが正しくありません。');
  const threshold=tolerance===0?1:Math.max(12,tolerance*2.55);
  // Transparent art: every sufficiently visible stroke can be a boundary, including white.
  // Opaque art: use the consistent canvas-corner background instead of assuming black ink.
  const corners=[0,width-1,(height-1)*width,count-1].map(index=>index*4);
  const visibleCorners=corners.filter(at=>source[at+3]!>=240);
  const matching=(a:number,b:number)=>[0,1,2].every(channel=>Math.abs(source[a+channel]!-source[b+channel]!)<=24);
  // An isolated stroke may touch one corner. Choose the majority, not simply the first.
  const reference=visibleCorners.reduce<{at:number;matches:number}|null>((best,at)=>{
    const matches=visibleCorners.filter(other=>matching(at,other)).length;
    return !best||matches>best.matches?{at,matches}:best;
  },null);
  // Three corners of an outline (e.g. a frame) can be opaque ink on
  // transparent paper. Check the interior before trusting a corner vote.
  // Equally spaced probes can all land on the rulings of a grid. Take
  // one deterministic sample inside each cell, varying its offset along
  // both axes. Small interiors are exact. Large ones cost at most 1024
  // reads. The classifier key changes if the background decision flips.
  let transparentPaper=false;
  if(visibleCorners.length>=3&&width>2&&height>2){
    const cols=Math.min(32,width-2),rows=Math.min(32,height-2);
    let blank=0;
    for(let i=0;i<cols*rows;i++){
      const x=1+Math.floor((i%cols+(i*Math.SQRT2)%1)*(width-2)/cols);
      const y=1+Math.floor((Math.floor(i/cols)+(i*Math.sqrt(3))%1)*(height-2)/rows);
      if(!source[(y*width+x)*4+3])blank++;
    }
    transparentPaper=blank*2>cols*rows;
  }
  const opaqueBackground=!transparentPaper&&reference&&reference.matches>=3?reference.at:undefined;
  const uncertainOpaqueBackground=!transparentPaper&&visibleCorners.length>=3&&opaqueBackground===undefined;
  const key=opaqueBackground===undefined?String(uncertainOpaqueBackground):source.slice(opaqueBackground,opaqueBackground+3).join(',');
  return {key,alphaThreshold:opaqueBackground===undefined&&!uncertainOpaqueBackground?Math.ceil(threshold):undefined,ink:(i:number)=>{
    const p=i*4,alpha=source[p+3]!;
    if(!alpha)return 0;
    if(opaqueBackground===undefined){
      // On an ambiguous opaque canvas, fall back conservatively to the old
      // darkness detector instead of marking the entire picture as a wall.
      const ink=uncertainOpaqueBackground
        ?(255-(source[p]!*.2126+source[p+1]!*.7152+source[p+2]!*.0722))*alpha/255
        :alpha;
      return +(ink>=threshold);
    }else{
      // Avoid per-pixel array creation: this runs up to 16 million times on 4000px art.
      const colorDifference=Math.max(
        Math.abs(source[p]!-source[opaqueBackground]!),
        Math.abs(source[p+1]!-source[opaqueBackground+1]!),
        Math.abs(source[p+2]!-source[opaqueBackground+2]!));
      return +(colorDifference*alpha/255>=threshold||alpha<240&&240-alpha>=threshold);
    }
  }};
}

export function fillBoundaries(source:Uint8Array,width:number,height:number,tolerance:number,gap:number,manual:Walls=[],adaptive=false,
 sparse?:{occupied:ReadonlySet<number>;side:number}){
  const count=width*height,walls=new Uint8Array(count);
  const {ink,alphaThreshold}=lineClassifier(source,width,height,tolerance);
  // The ordinary transparent reference needs only alpha. Separate this
  // loop from the colour classifier, including on sparse transfers.
  const classify=(from:number,to:number)=>{
    if(alphaThreshold!==undefined){
      for(let i=from;i<to;i++)walls[i]=+(source[i*4+3]!>=alphaThreshold);
    }else for(let i=from;i<to;i++)walls[i]=ink(i);
  };
  if(sparse){
    const {side,occupied}=sparse,cols=Math.ceil(width/side);
    for(const id of occupied){
      const x=id%cols*side,y=Math.floor(id/cols)*side,w=Math.min(width-x,side);
      for(let v=y;v<Math.min(height,y+side);v++){
        const start=v*width+x;
        classify(start,start+w);
      }
    }
  }else classify(0,count);
  // Adaptive closure validates whole contours. Keep legacy pixel scans for
  // explicit gap widths and previously saved analyses only.
  const radius=adaptive?0:Math.round(limit(gap,0,32));
  const needsOriginal=radius>0||manual.some(edit=>edit.remove&&edit.preserveInk);
  const original=needsOriginal?walls.slice():walls;
  const bridges=new Uint8Array(count),candidates:GapCandidate[]=[];
  const directions=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]] as const;
  const tipDirection=(at:Point)=>{
    const neighbors=directions.filter(([dx,dy])=>{
      const x=at.x+dx,y=at.y+dy;
      return x>=0&&y>=0&&x<width&&y<height&&original[y*width+x];
    });
    return neighbors.length===1?neighbors[0]:null;
  };
  /** Reject bridges that graze a third stroke or a separate closed contour.
   * The only nearby ink allowed is the two selected tip pixels. This avoids
   * automatically sealing a narrow corridor alongside another line. */
  const hasClearBridgeCorridor=(a:Point,b:Point)=>{
    const dx=Math.sign(b.x-a.x),dy=Math.sign(b.y-a.y);
    const steps=Math.max(Math.abs(b.x-a.x),Math.abs(b.y-a.y));
    if(steps<2)return false;
    for(let step=1;step<steps;step++){
      const x=a.x+dx*step,y=a.y+dy*step;
      if(x<0||y<0||x>=width||y>=height||original[y*width+x]||bridges[y*width+x])return false;
      for(let ny=y-1;ny<=y+1;ny++)for(let nx=x-1;nx<=x+1;nx++){
        if(nx<0||ny<0||nx>=width||ny>=height||(!original[ny*width+nx]&&!bridges[ny*width+nx]))continue;
        if(nx===a.x&&ny===a.y||nx===b.x&&ny===b.y)continue;
        return false;
      }
    }
    return true;
  };
  const connect=(x:number,y:number,dx:number,dy:number)=>{
    // Dense line art may hit the bounded review budget early. No further
    // scan can produce a reviewable bridge after that point.
    if(candidates.length>=4096)return;
    let from:Point|null=null,steps=0;
    while(x>=0&&y>=0&&x<width&&y<height){
      if(original[y*width+x]){
        if(from&&steps>1&&steps<=radius+1){
          const distance=Math.hypot(x-from.x,y-from.y);
          // Diagonal scanning must find a real gap, not bridge a corner around an existing line.
          const first=tipDirection(from),last=tipDirection({x,y});
          const alignment=first&&last&&
            ((x-from.x)*first[0]+(y-from.y)*first[1])/distance<=-.9&&
            ((from.x-x)*last[0]+(from.y-y)*last[1])/distance<=-.9;
          // Automatic repairs are restricted to two opposing, unambiguous tips.
          // Parallel strokes, corners and junctions remain open unless manually accepted.
          if(alignment&&distance<=radius+1&&hasClearBridgeCorridor(from,{x,y})&&(!dx||!dy||
            (!original[from.y*width+from.x+dx]&&!original[(from.y+dy)*width+from.x]))){
            // Never apply a bridge that cannot be represented in the review list.
            // Otherwise the 4097th gap becomes an invisible, unreviewable wall.
            if(candidates.length<4096){
              candidates.push({from,to:{x,y},length:distance-1,kind:'tips'});
              for(let step=1;step<steps;step++){
                const i=(from.y+dy*step)*width+from.x+dx*step;
                walls[i]=bridges[i]=1;
              }
            }
          }
        }
        from={x,y};steps=0;
      }
      if(from&&++steps>radius+1)from=null;
      x+=dx;y+=dy;
    }
  };
  if(radius){
    // At gap=1, diagonal tips separated by even one missing pixel are
    // 2*sqrt(2) apart, exceeding the allowed radius+1=2. Skip four
    // full-canvas diagonal scans that cannot produce a valid repair.
    const diagonals=radius>1;
    for(let x=0;x<width;x++){
      connect(x,0,0,1);
      if(diagonals){connect(x,0,1,1);connect(x,0,-1,1);}
    }
    for(let y=0;y<height;y++){
      connect(0,y,1,0);
      if(y&&diagonals){connect(0,y,1,1);connect(width-1,y,-1,1);}
    }
  }
  // A missing corner has two perpendicular line tips. The ordinary straight
  // bridge deliberately rejects these; pair only nearby unambiguous tips and
  // require a clear corridor so this cannot glue together unrelated strokes.
  if(radius>0&&candidates.length<4096){
    type CornerTip={x:number;y:number;dx:number;dy:number;at:number};
    const tips:CornerTip[]=[],bins=new Map<string,CornerTip[]>();
    const tile=5,edgeReach=Math.min(radius+1,4);
    for(let y=1;y<height-1&&tips.length<=8192;y++)for(let x=1;x<width-1;x++){
      const at=y*width+x;
      if(!original[at])continue;
      let count=0,dx=0,dy=0;
      for(const [nx,ny] of directions){
        if(original[(y+ny)*width+x+nx]){
          count++;dx=nx;dy=ny;
          if(count>1)break;
        }
      }
      if(count!==1)continue;
      const tip={x,y,dx,dy,at};
      tips.push(tip);
      const key=Math.floor(x/tile)+','+Math.floor(y/tile);
      const group=bins.get(key)??[];
      group.push(tip);bins.set(key,group);
    }
    // Dense hatching is not a safe place for automatic corner closure.
    if(tips.length<=8192)for(const a of tips){
      if(candidates.length>=4096)break;
      if(bridges[a.at])continue;
      const cellX=Math.floor(a.x/tile),cellY=Math.floor(a.y/tile);
      const possible:CornerTip[]=[];
      for(let cy=cellY-1;cy<=cellY+1;cy++)
        for(let cx=cellX-1;cx<=cellX+1;cx++)
          for(const b of bins.get(cx+','+cy)??[]){
            if(b.at<=a.at||bridges[b.at])continue;
            // Also accept staggered, facing tips. Look two samples back
            // to reject a one-pixel spur or a sudden turn at either end.
            const staggered=a.dx*b.dx+a.dy*b.dy<0;
            if(!staggered&&Math.abs(a.dx*b.dx+a.dy*b.dy)>0.01)continue;
            const vx=b.x-a.x,vy=b.y-a.y,distance=Math.hypot(vx,vy);
            if(distance<=1.5||distance>edgeReach)continue;
            if(staggered){
              const sustained=(p:CornerTip)=>{
                const x=p.x+2*p.dx,y=p.y+2*p.dy;
                return x>=0&&x<width&&y>=0&&y<height&&original[y*width+x];
              };
              if(!vx||!vy||Math.abs(vx)===Math.abs(vy)||!sustained(a)||!sustained(b)||
                 -(a.dx*vx+a.dy*vy)<.88*distance*Math.hypot(a.dx,a.dy)||
                 b.dx*vx+b.dy*vy<.88*distance*Math.hypot(b.dx,b.dy))continue;
            }
            if((-a.dx*vx-a.dy*vy)/distance<.35||
               (b.dx*vx+b.dy*vy)/distance<.35)continue;
            possible.push(b);
          }
      if(possible.length!==1)continue;
      const b=possible[0]!,steps=Math.max(Math.abs(b.x-a.x),Math.abs(b.y-a.y));
      const cells:number[]=[];
      let clear=true;
      for(let step=1;step<steps&&clear;step++){
        const x=Math.round(a.x+(b.x-a.x)*step/steps);
        const y=Math.round(a.y+(b.y-a.y)*step/steps);
        if(x<1||y<1||x>=width-1||y>=height-1||original[y*width+x]||bridges[y*width+x]){
          clear=false;break;
        }
        for(let yy=y-1;yy<=y+1&&clear;yy++)
          for(let xx=x-1;xx<=x+1;xx++){
            const at=yy*width+xx;
            if(at!==a.at&&at!==b.at&&(original[at]||bridges[at])){clear=false;break;}
          }
        cells.push(y*width+x);
      }
      if(!clear||!cells.length)continue;
      candidates.push({from:{x:a.x,y:a.y},to:{x:b.x,y:b.y},length:Math.hypot(b.x-a.x,b.y-a.y)-1,kind:'tips'});
      for(const at of cells)walls[at]=bridges[at]=1;
    }
  }
  // Thick stroke caps have multiple adjacent ink pixels, so the one-neighbor
  // tip detector cannot see them. Find the center of a cardinal cap from its
  // cross section behind the tip, and require a sustained inward stroke.
  // Only close a mutually unique, perpendicular pair on the SAME contour.
  // Separate strokes and ambiguous caps remain available for manual repair.
  if(radius>=5&&candidates.length<4096){
    type Cap={x:number;y:number;dx:number;dy:number;at:number;thickness:number};
    const caps:Cap[]=[],tile=radius+33,bins=new Map<string,Cap[]>();
    const ink=(x:number,y:number)=>x>=0&&y>=0&&x<width&&y<height&&!!original[y*width+x];
    for(let y=1;y<height-1&&caps.length<=8192;y++)for(let x=1;x<width-1&&caps.length<=8192;x++){
      if(!ink(x,y))continue;
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]] as const){
        if(ink(x+dx,y+dy)||ink(x+2*dx,y+2*dy)||!ink(x-dx,y-dy)||!ink(x-3*dx,y-3*dy))continue;
        const cx=x-3*dx,cy=y-3*dy,px=-dy,py=dx;
        let lo=0,hi=0;
        while(lo<32&&ink(cx-(lo+1)*px,cy-(lo+1)*py))lo++;
        while(hi<32&&ink(cx+(hi+1)*px,cy+(hi+1)*py))hi++;
        const thickness=lo+hi+1;
        if(lo===32||hi===32||thickness<3||!(hi===lo||hi===lo+1))continue;
        let sustained=true;
        for(let step=1;step<=thickness+2;step++)if(!ink(x-step*dx,y-step*dy)){sustained=false;break;}
        if(!sustained)continue;
        const cap={x,y,dx,dy,at:y*width+x,thickness};
        caps.push(cap);
        const key=Math.floor(x/tile)+','+Math.floor(y/tile);
        const bin=bins.get(key)??[];bin.push(cap);bins.set(key,bin);
      }
    }
    if(caps.length<=8192){
      // Label original ink lazily only when a plausible thick-cap pair exists.
      let components:Uint32Array|undefined,component=0;
      const componentAt=(at:number)=>{
        components??=new Uint32Array(count);
        const labels=components;
        if(!labels[at]){
          component++;
          spans(width,height,at,i=>!!original[i]&&!labels[i],i=>{labels[i]=component;});
        }
        return labels[at];
      };
      // A brush's visible rounded cap is not a single center pixel.
      // Search its actual terminal edge: the nearest two ink pixels can be
      // within the gap setting even when the axial tips are farther apart.
      const edgeCache=new Map<Cap,Point[]>();
      const edge=(cap:Cap)=>{
        const cached=edgeCache.get(cap);if(cached)return cached;
        const out:Point[]=[],half=Math.min(16,Math.ceil(cap.thickness/2));
        for(let offset=-half;offset<=half;offset++){
          for(let back=0;back<=half+1;back++){
            const x=cap.x-back*cap.dx-offset*cap.dy,y=cap.y-back*cap.dy+offset*cap.dx;
            if(ink(x,y)&&!ink(x+cap.dx,y+cap.dy)){out.push({x,y});break;}
          }
        }
        edgeCache.set(cap,out);return out;
      };
      const route=(a:Cap,b:Cap)=>{
        const vx=b.x-a.x,vy=b.y-a.y,distance=Math.hypot(vx,vy);
        if(distance<=1.5||distance>radius+1+Math.min(16,Math.ceil(a.thickness/2))+Math.min(16,Math.ceil(b.thickness/2))||
          a.dx*b.dx+a.dy*b.dy!==0||
          (a.dx*vx+a.dy*vy)/distance<.35||(-b.dx*vx-b.dy*vy)/distance<.35||
          componentAt(a.at)!==componentAt(b.at))return null;
        let best:{from:Point;to:Point;cells:number[];distance:number}|null=null;
        for(const from of edge(a))for(const to of edge(b)){
          const dx=to.x-from.x,dy=to.y-from.y,length=Math.hypot(dx,dy);
          if(length<=1||length>radius+1||(best&&length>=best.distance)||
            (a.dx*dx+a.dy*dy)/length<.2||(-b.dx*dx-b.dy*dy)/length<.2)continue;
          const steps=Math.max(Math.abs(dx),Math.abs(dy)),cells:number[]=[];
          let clear=true;
          for(let step=1;step<steps&&clear;step++){
            const x=Math.round(from.x+dx*step/steps),y=Math.round(from.y+dy*step/steps),at=y*width+x;
            if(original[at]||bridges[at]){clear=false;break;}
            for(let yy=Math.max(0,y-1);yy<=Math.min(height-1,y+1)&&clear;yy++)
              for(let xx=Math.max(0,x-1);xx<=Math.min(width-1,x+1);xx++){
                const i=yy*width+xx;
                if(bridges[i]){clear=false;break;}
                if(!original[i])continue;
                // Only ink immediately adjacent to the chosen terminal edge
                // pixels may be touched by the bridge corridor.
                if(Math.hypot(xx-from.x,yy-from.y)>2.5&&Math.hypot(xx-to.x,yy-to.y)>2.5){clear=false;break;}
              }
            cells.push(at);
          }
          if(clear&&cells.length)best={from,to,cells,distance:length};
        }
        return best;
      };
      const matches=new Map<Cap,Cap[]>();
      for(const a of caps){
        const cx=Math.floor(a.x/tile),cy=Math.floor(a.y/tile);
        for(let y=cy-1;y<=cy+1;y++)for(let x=cx-1;x<=cx+1;x++)
          for(const b of bins.get(x+','+y)??[]){
            if(b.at<=a.at||!route(a,b))continue;
            const first=matches.get(a)??[],second=matches.get(b)??[];
            first.push(b);second.push(a);matches.set(a,first);matches.set(b,second);
          }
      }
      for(const [a,others] of matches){
        if(candidates.length>=4096)break;
        if(others.length!==1)continue;
        const b=others[0]!;
        if(b.at<=a.at||matches.get(b)?.length!==1)continue;
        const bridge=route(a,b);
        if(!bridge)continue;
        candidates.push({from:bridge.from,to:bridge.to,length:bridge.distance-1,kind:'tips'});
        for(const at of bridge.cells)walls[at]=bridges[at]=1;
      }
    }
  }
  if(gap>0&&candidates.length<4096)extendContours(source,width,height,walls,bridges,Math.min(32,gap),candidates,adaptive);
  for(const {remove,preserveInk,points} of manual){
    for(let i=0;i<points.length;i++){
      const a=points[Math.max(0,i-1)]!,b=points[i]!,steps=Math.max(1,Math.ceil(Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))*2));
      for(let j=0;j<=steps;j++){
        const x=Math.floor(a.x+(b.x-a.x)*j/steps),y=Math.floor(a.y+(b.y-a.y)*j/steps);
        if(x<0||x>=width||y<0||y>=height)continue;
        const index=y*width+x;
        if(remove&&preserveInk&&original[index])continue;
        walls[index]=remove?0:1;
        bridges[index]=0;
      }
    }
  }
  const remaining=candidates.filter(({from,to,path})=>{
    if(path)return path.some(p=>bridges[p.y*width+p.x]);
    const dx=to.x-from.x,dy=to.y-from.y,steps=Math.max(Math.abs(dx),Math.abs(dy));
    for(let i=1;i<steps;i++){
      const x=Math.round(from.x+dx*i/steps),y=Math.round(from.y+dy*i/steps);
      if(bridges[y*width+x])return true;
    }
    return false;
  });
  return {walls,bridges,candidates:remaining};
}

export function buildRegions(source:Uint8Array,width:number,height:number,tolerance:number,gap:number,manual:Walls,compact=false,adaptive=false):RegionGraph{
  const count=width*height,{walls,bridges,candidates}=fillBoundaries(source,width,height,tolerance,gap,manual,adaptive);
  // A blank image has one outside region. Avoid a 4K flood-fill queue and
  // two full-canvas topology scans when there are no boundary pixels.
  if(walls.indexOf(1)<0){
    return {width,height,walls,bridges,labels:(compact?new Uint8Array(count):new Uint32Array(count)).fill(1),
      external:Uint8Array.of(0,1),count:1,candidates,anchors:Uint32Array.of(0,0),hasInk:false,
      neighborOffsets:Uint32Array.of(0,1,2),neighbors:Uint32Array.of(1,0),depth:Int32Array.of(0,0)};
  }
  // Compact graphs are transient and never manually edited. Grow before
  // assigning the first ID that cannot be represented, never truncate IDs.
  let labels:RegionGraph['labels']=compact?new Uint8Array(count):new Uint32Array(count);
  const external:number[]=[0],anchors=[0];
  let regions=0,hasInk=false;
  for(let i=0;i<count;i++){
    if(walls[i]){hasInk=true;continue;}
    if(labels[i])continue;
    regions++;anchors.push(i);
    if(regions===256&&labels instanceof Uint8Array)labels=new Uint16Array(labels);
    if(regions===65536&&labels instanceof Uint16Array)labels=new Uint32Array(labels);
    const outside=spans(width,height,i,j=>!walls[j]&&!labels[j],j=>{labels[j]=regions;});
    external.push(outside?1:0);
  }
  const externalFlags=Uint8Array.from(external);
  return {width,height,walls,bridges,labels,external:externalFlags,count:regions,candidates,anchors:Uint32Array.from(anchors),hasInk,
    ...(compact?{neighborOffsets:new Uint32Array(),neighbors:new Uint32Array(),depth:new Int32Array()}:regionTopology(labels,width,height,externalFlags))};
}

export function roundedEdge(mask:MaskData,radius:number,grow:boolean){
  const {width,height,alpha}=mask,distances=new Uint16Array(alpha.length);
  const far=0x7fff;
  for(let i=0;i<alpha.length;i++)distances[i]=(alpha[i]!>127)===grow?0:far;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x;
    let distance=distances[i]!;
    if(x)distance=Math.min(distance,distances[i-1]!+10);
    if(y)distance=Math.min(distance,distances[i-width]!+10,
      x?distances[i-width-1]!+14:far,x+1<width?distances[i-width+1]!+14:far);
    distances[i]=distance;
  }
  for(let y=height-1;y>=0;y--)for(let x=width-1;x>=0;x--){
    const i=y*width+x;
    let distance=distances[i]!;
    if(x+1<width)distance=Math.min(distance,distances[i+1]!+10);
    if(y+1<height)distance=Math.min(distance,distances[i+width]!+10,
      x?distances[i+width-1]!+14:far,x+1<width?distances[i+width+1]!+14:far);
    distances[i]=distance;
  }
  return Uint8Array.from(alpha,(a,i)=>{
    const fade=limit(((radius+.5)*10-distances[i]!)/10,0,1);
    return grow?Math.max(a,Math.round(255*fade)):Math.min(a,Math.round(255*(1-fade)));
  });
}

export function unpaintedFillEdges(mask:MaskData,pixels:Uint8ClampedArray|null,selection:MaskData|null,ink:Uint8Array){
  const nearby=growOrShrink(mask,2,'grow').alpha,remaining=new Uint8Array(nearby.length);
  for(let i=0;i<remaining.length;i++){
    if(nearby[i]&&!mask.alpha[i]&&(!selection||selection.alpha[i])&&!ink[i]&&!(pixels?.[i*4+3]))
      remaining[i]=255;
  }
  return remaining;
}

/** A gap-assisted flood from inside an artwork must not silently paint the outside.
 * Intended outside fills near an edge remain available without interruption.
 * Checking border flags is O(width + height), independent of canvas area. */
export function needsLeakingFillReview(mask:MaskData,point:Point|undefined,gap:number):boolean{
  if(gap<=0||!point||!mask.alpha.length)return false;
  const {width,height,alpha}=mask;
  if(width<3||height<3)return false;
  const margin=Math.max(2,Math.ceil(gap));
  if(point.x<=margin||point.y<=margin||point.x>=width-margin||point.y>=height-margin)return false;
  let edges=0;
  let top=false,bottom=false,left=false,right=false;
  for(let x=0;x<width;x++){
    if(alpha[x])top=true;
    if(alpha[(height-1)*width+x])bottom=true;
  }
  for(let y=0;y<height;y++){
    if(alpha[y*width])left=true;
    if(alpha[y*width+width-1])right=true;
  }
  edges=Number(top)+Number(bottom)+Number(left)+Number(right);
  return edges>=1;
}

export function* sampledPath(points:readonly Point[]){
  for(let i=0;i<points.length;i++){
    const a=points[Math.max(0,i-1)]!,b=points[i]!;
    const steps=Math.max(1,Math.ceil(Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))*2));
    for(let j=1;j<=steps;j++)yield {x:a.x+(b.x-a.x)*j/steps,y:a.y+(b.y-a.y)*j/steps};
  }
}

export function fillMask(source:Uint8Array,width:number,height:number,settings:FillSettings,points:readonly Point[],
  graph:RegionGraph|null,selection:MaskData|null,bridges?:Uint8Array,destination?:Uint8Array|null):MaskData{
  if(settings.colorGesture==='loop'||settings.method==='lasso-closed'){
    const eight=splitEight(points);
    if(eight){
      const paint=(loop:readonly Point[])=>singleMask(source,width,height,settings,loop,graph,selection,bridges,destination);
      const a=paint(eight.loops[0]),b=paint(eight.loops[1]);
      for(let i=0;i<a.alpha.length;i++)a.alpha[i]=Math.max(a.alpha[i]!,b.alpha[i]!);
      return a;
    }
  }
  return singleMask(source,width,height,settings,points,graph,selection,bridges,destination);
}
function singleMask(source:Uint8Array,width:number,height:number,settings:FillSettings,points:readonly Point[],
  graph:RegionGraph|null,selection:MaskData|null,bridges?:Uint8Array,destination?:Uint8Array|null):MaskData{
  const length=width*height;
  let alpha:Uint8Array=new Uint8Array(length);
  const seed=(point:Point)=>{
    const x=Math.floor(point.x),y=Math.floor(point.y);
    return x<0||y<0||x>=width||y>=height?-1:y*width+x;
  };
  if(settings.method==='lasso'||settings.method==='lasso-closed'){
    if(points.length<3)throw Error('塗る範囲を一筆で囲んでください。');
    alpha=rasterizeSelection({type:'lasso',points},width,height).alpha;
    if(settings.method==='lasso-closed'){
      if(!graph)throw Error('先に線画を解析してください。');
      // Match insideLoop: an unbroken lasso within a larger area is a shape.
      let touchesInk=false;
      const rejected=new Uint8Array(graph.count+1);
      for(const id of settings.excluded??[])rejected[id]=1;
      for(let i=0;i<length;i++){
        const id=graph.labels[i]!;
        if(!id){if(alpha[i])touchesInk=true;continue;}
        if(!alpha[i])rejected[id]=1;
      }
      if(!touchesInk&&!settings.excluded?.length&&settings.emptyLoopAsShape)
        return fillMask(source,width,height,{...settings,method:'lasso'},points,null,selection,bridges,destination);
      for(let i=0;i<length;i++){
        const id=graph.labels[i]!;
        if(!id||rejected[id]||graph.external[id])alpha[i]=0;
      }
    }
  }else if(settings.method==='line'){
    if(!graph)throw Error('先に線画を解析してください。');
    const excluded=new Set(settings.excluded);
    const regions=new Set((settings.included??[]).filter(id=>!excluded.has(id)&&(!settings.closedOnly||!graph.external[id])));
    const traceRadius=Math.max(0,Math.min(12,Math.round((settings.traceWidth??1)/2-.5)));
    for(const point of sampledPath(points)){
      for(let y=-traceRadius;y<=traceRadius;y++)for(let x=-traceRadius;x<=traceRadius;x++){
        if(x*x+y*y>traceRadius*traceRadius)continue;
        const i=seed({x:point.x+x,y:point.y+y}),id=graph.labels[i]??0;
        if(id&&!excluded.has(id)&&(!settings.closedOnly||!graph.external[id]))regions.add(id);
      }
    }
    if(!regions.size)throw new NoFillRegion();
    const selected=new Uint8Array(graph.count+1);
    for(const id of regions)selected[id]=255;
    for(let i=0;i<length;i++)alpha[i]=selected[graph.labels[i]!]!;
  }else{
    const target=seed(points[0]??{x:-1,y:-1});
    if(target<0)throw Error('キャンバスの中を指定してください。');
    let p=target*4;const tolerance=settings.tolerance*2.55,alphaTolerance=(settings.alphaTolerance??settings.tolerance)*2.55;
    const equalColor=(i:number)=>{
      const a=i*4,sa=source[a+3]!,ta=source[p+3]!;
      if(!sa&&!ta)return true;
      if(!sa||!ta)return Math.abs(sa-ta)<=alphaTolerance;
      const rgb=Math.hypot(source[a]!-source[p]!,source[a+1]!-source[p+1]!,source[a+2]!-source[p+2]!)/Math.sqrt(3);
      return rgb<=tolerance&&Math.abs(sa-ta)<=alphaTolerance;
    };
    if(settings.colorGesture==='loop'){
      const area=rasterizeSelection({type:'lasso',points},width,height).alpha;
      let first=area.findIndex(a=>a>127);
      if(first>=0){
        // Sample the interior, not the first point on the outline.
        const center=points.reduce((a,b)=>({x:a.x+b.x/points.length,y:a.y+b.y/points.length}),{x:0,y:0});
        const at=seed(center);if(at>=0&&area[at])first=at;
        p=first*4;
        if(settings.contiguous)spans(width,height,first,i=>!alpha[i]&&!!area[i]&&equalColor(i),i=>{alpha[i]=area[i]!;});
        else for(let i=0;i<length;i++)if(area[i]&&equalColor(i))alpha[i]=area[i]!;
      }
    }else if(settings.contiguous||settings.colorGesture==='cross'){
      for(const point of sampledPath(points)){
        const start=seed(point);
        if(settings.colorGesture==='cross')p=start*4;
        if(start<0||alpha[start]||bridges?.[start]||!equalColor(start))continue;
        spans(width,height,start,i=>!alpha[i]&&!bridges?.[i]&&equalColor(i),i=>{alpha[i]=255;});
      }
    }else for(let i=0;i<length;i++)if(equalColor(i))alpha[i]=255;
  }
  const edge=settings.edge??0;
  if(edge&&alpha.some(Boolean)){
    const radius=Math.min(24,Math.abs(edge)),mask={width,height,alpha};
    alpha=settings.edgeShape==='round'?roundedEdge(mask,radius,edge>0):growOrShrink(mask,radius,edge>0?'grow':'shrink').alpha;
  }
  // Optional subpixel coverage along the edge. Keep the precise binary result
  // as the default: on the current layer a soft edge can otherwise tint ink.
  if(settings.antialias&&alpha.some(Boolean))
    alpha=roundedEdge({width,height,alpha},1,true);
  // Parse the source-match color once, not once for every filled 4K pixel.
  const matchRgb=settings.condition==='color'?colorChannels(settings.matchColor??settings.color):undefined;
  if(!selection&&(!settings.condition||settings.condition==='all')&&(!graph||!edge&&!settings.antialias))return {width,height,alpha};
  for(let i=0;i<length;i++){
    if(!alpha[i])continue;
    // Expansion / smoothing may cover ink, but a closed-region trace must
    // never spill into the exterior label even at its boundary.
    if((settings.method==='line'&&settings.closedOnly||settings.method==='lasso-closed')&&graph&&graph.external[graph.labels[i]!]){
      alpha[i]=0;continue;
    }
    if(selection)alpha[i]=Math.round(alpha[i]!*selection.alpha[i]!/255);
    // The reference controls geometry; the destination controls pixel conditions.
    if(!destinationEligible(destination,i,settings,matchRgb))alpha[i]=0;
  }
  return {width,height,alpha};
}

export function applyColor(result:Uint8ClampedArray,p:number,rgb:readonly number[],a:number,erase:boolean,alphaLocked:boolean){
  const background=result[p+3]!/255;
  if(erase){
    if(alphaLocked)return;
    result[p+3]=background*(1-a)*255;
    if(!result[p+3])result.fill(0,p,p+3);
    return;
  }
  if(alphaLocked){
    if(background)for(let c=0;c<3;c++)result[p+c]=rgb[c]!*a+result[p+c]!*(1-a);
    return;
  }
  const total=a+background*(1-a);
  for(let c=0;c<3;c++)result[p+c]=(rgb[c]!*a+result[p+c]!*background*(1-a))/total;
  result[p+3]=total*255;
}
export const colorChannels=(color:string)=>[1,3,5].map(offset=>parseInt(color.slice(offset,offset+2),16));
export function destinationEligible(destination:Uint8Array|null|undefined,index:number,settings:FillSettings,matchRgb?:readonly number[]){
  if(settings.condition==='transparent')return !(destination?.[index*4+3]??0);
  if(settings.condition==='color'){
    const p=index*4,rgb=matchRgb??colorChannels(settings.matchColor??settings.color);
    return !!destination?.[p+3]&&
      Math.hypot(destination[p]!-rgb[0]!,destination[p+1]!-rgb[1]!,destination[p+2]!-rgb[2]!)<=settings.tolerance*4.42;
  }
  return true;
}

export function colorMask(target:Uint8Array|null,mask:MaskData,settings:FillSettings,alphaLocked:boolean){
  const result=target?new Uint8ClampedArray(target):new Uint8ClampedArray(mask.alpha.length*4);
  const rgb=colorChannels(settings.color);
  if(settings.opacity===1&&!settings.erase&&!alphaLocked){
    // Native byte order on both sides. Partial edge coverage still uses
    // the original straight-alpha blend, including its rounding rules.
    const rgba=new Uint8ClampedArray([...rgb,255]);
    const ink=new Uint32Array(rgba.buffer)[0]!,out=new Uint32Array(result.buffer);
    const coverage=mask.alpha;
    for(let i=0;i<coverage.length;i++){
      const a=coverage[i]!;
      if(a===255)out[i]=ink;
      else if(a)applyColor(result,i*4,rgb,a/255,false,false);
    }
    return result;
  }
  for(let i=0;i<mask.alpha.length;i++){
    const a=mask.alpha[i]!*settings.opacity/255;
    if(a===1&&!settings.erase&&!alphaLocked){
      const p=i*4;result[p]=rgb[0]!;result[p+1]=rgb[1]!;result[p+2]=rgb[2]!;result[p+3]=255;
    }else if(a)applyColor(result,i*4,rgb,a,settings.erase,alphaLocked);
  }
  return result;
}

/** Skip allocating a full 4K RGBA output for operations that cannot paint.
 * Diagnostics still use the ordinary path to preserve their exact output. */
export function fillGuaranteedUnchanged(mask:MaskData,settings:Pick<FillSettings,'opacity'|'erase'>,
 alphaLocked:boolean,target:Uint8Array|null):boolean{
 if(settings.opacity===0||(settings.erase&&(alphaLocked||target===null)))return true;
 const alpha=mask.alpha;
 for(let i=0;i<alpha.length;i++)if(alpha[i])return false;
 return true;
}

/** Only pixels inside the fill mask can differ from the original layer.
 * Avoid a four-channel full-canvas comparison for every 4K fill operation. */
export function hasFillPixelChanges(result:Uint8ClampedArray,target:Uint8Array|null,mask:MaskData):boolean{
 for(let i=0;i<mask.alpha.length;i++){
   if(!mask.alpha[i])continue;
   const p=i*4;
   if(result[p]!== (target?.[p]??0)||result[p+1]!== (target?.[p+1]??0)||
      result[p+2]!== (target?.[p+2]??0)||result[p+3]!== (target?.[p+3]??0))return true;
 }
 return false;
}

export function paintColorHints(graph:RegionGraph,hints:readonly ColorHint[],target:Uint8Array|null,
  selection:MaskData|null,settings:FillSettings,alphaLocked:boolean){
  const {width,height,labels}=graph,assignments=new Map<number,number>(),colors=hints.map(hint=>{
    return {erase:hint.color===null,channels:hint.color?colorChannels(hint.color):[]};
  });
  const excluded=new Set(settings.excluded);
  for(const [index,hint] of hints.entries()){
    const radius=Math.max(0,Math.floor((hint.width-1)/2));
    for(const point of sampledPath(hint.points)){
      const px=Math.floor(point.x),py=Math.floor(point.y);
      for(let y=-radius;y<=radius;y++)for(let x=-radius;x<=radius;x++){
        if(x*x+y*y>radius*radius||px+x<0||py+y<0||px+x>=width||py+y>=height)continue;
        const id=labels[(py+y)*width+px+x]!;
        if(id&&!excluded.has(id)&&(!settings.closedOnly||!graph.external[id]))assignments.set(id,index);
      }
    }
  }
  if(!assignments.size)throw Error('色指示が塗れる領域に触れていません。');
  const alpha=new Uint8Array(labels.length),pixels=target?new Uint8ClampedArray(target):new Uint8ClampedArray(labels.length*4);
  const matchRgb=settings.condition==='color'?colorChannels(settings.matchColor??settings.color):undefined;
  for(let i=0;i<labels.length;i++){
    const id=assignments.get(labels[i]!);
    if(id===undefined)continue;
    const color=colors[id]!,selected=selection?.alpha[i]??255,value=selected*settings.opacity/255;
    if(!value||!destinationEligible(target,i,settings,matchRgb))continue;
    alpha[i]=selected;
    applyColor(pixels,i*4,color.channels,value,color.erase,alphaLocked);
  }
  return {pixels,mask:{width,height,alpha}};
}

type GapNeighborhood=Pick<RegionGraph,'width'|'height'|'walls'|'bridges'|'candidates'>;
export function suggestLocalGaps(graph:GapNeighborhood,at:Point,reach:number,manual:Walls){
  const {width,height,walls,bridges}=graph;
  const radius=Math.max(3,Math.min(12,reach)),extent=radius+3;
  const isInk=(x:number,y:number)=>x>=0&&y>=0&&x<width&&y<height&&
    !!walls[y*width+x]&&!bridges[y*width+x];
  const isBridge=(x:number,y:number)=>x>=0&&y>=0&&x<width&&y<height&&!!bridges[y*width+x];
  const directions=[[-1,0],[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1]] as const;
  const nodes:Array<{x:number;y:number;inward:Point;tip:boolean;junction:boolean}>=[];
  for(let y=Math.max(0,Math.ceil(at.y-extent));y<=Math.min(height-1,Math.floor(at.y+extent));y++){
    for(let x=Math.max(0,Math.ceil(at.x-extent));x<=Math.min(width-1,Math.floor(at.x+extent));x++){
      if(!isInk(x,y))continue;
      const neighbors=directions.map(([dx,dy])=>isInk(x+dx,y+dy));
      const ink=neighbors.filter(Boolean).length;
      if(!ink||ink===8)continue;
      const branches=neighbors.filter((filled,index)=>filled&&!neighbors[(index+7)%8]).length;
      const inward=directions.reduce((sum,[dx,dy],index)=>neighbors[index]?{x:sum.x+dx,y:sum.y+dy}:sum,{x:0,y:0});
      nodes.push({x,y,inward,tip:ink<=3&&branches===1,junction:branches>=3});
    }
  }
  // Only offer unambiguous, outward-facing tips. Junctions and stroke edges
  // remain available to the manual bridge tool, but are unsafe guesses.
  const tips=nodes.filter(node=>node.tip&&!nodes.some(other=>other.junction&&
    Math.hypot(node.x-other.x,node.y-other.y)<=2));
  const proposals:Array<{candidate:GapCandidate;score:number}>=[];
  const rejected=new Set(manual.filter(edit=>edit.remove&&edit.preserveInk)
    .flatMap(edit=>edit.points.filter(point=>Math.hypot(point.x-at.x,point.y-at.y)<=extent*2)
      .map(point=>Math.round(point.x)+','+Math.round(point.y))));
  for(let i=0;i<tips.length;i++)for(let j=i+1;j<tips.length;j++){
    const a=tips[i]!,b=tips[j]!,dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
    if(length<1.99||length>radius+1)continue;
    const midpoint=Math.hypot((a.x+b.x)/2-at.x,(a.y+b.y)/2-at.y);
    if(midpoint>radius*.8+1)continue;
    const aLength=Math.hypot(a.inward.x,a.inward.y),bLength=Math.hypot(b.inward.x,b.inward.y);
    // Both stroke tangents must point away from their own ink and toward
    // the other tip. Reject perpendicular hairs and misleading corners.
    if(!aLength||!bLength||
      -(dx*a.inward.x+dy*a.inward.y)<.9*length*aLength||
      (dx*b.inward.x+dy*b.inward.y)<.9*length*bLength)continue;
    let obstruction=false;
    const steps=Math.max(Math.abs(dx),Math.abs(dy));
    for(let step=1;step<steps&&!obstruction;step++){
      const x=Math.round(a.x+dx*step/steps),y=Math.round(a.y+dy*step/steps);
      if(isInk(x,y)||isBridge(x,y)||rejected.has(x+','+y)){obstruction=true;break;}
      // A nearby third stroke makes this candidate unsafe even if the
      // candidate's centerline itself is clear. Keep manual boundary tools
      // available, but do not recommend it as an automatic gap.
      for(let nearY=y-1;nearY<=y+1&&!obstruction;nearY++)
        for(let nearX=x-1;nearX<=x+1;nearX++){
          if(nearX===a.x&&nearY===a.y||nearX===b.x&&nearY===b.y)continue;
          if(isInk(nearX,nearY)||isBridge(nearX,nearY)){obstruction=true;break;}
        }
    }
    if(obstruction)continue;
    const score=length+midpoint*.7;
    proposals.push({candidate:{from:{x:a.x,y:a.y},to:{x:b.x,y:b.y},length:length-1,kind:'tips'},score});
  }
  proposals.sort((a,b)=>a.score-b.score);
  const output:GapCandidate[]=[];
  const same=(a:Point,b:Point)=>a.x===b.x&&a.y===b.y;
  const orient=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const conflicts=(a:GapCandidate,b:GapCandidate)=>{
    // One tip must not be committed to two competing repairs.
    if([a.from,a.to].some(p=>[b.from,b.to].some(q=>same(p,q))))return true;
    // Crossing suggestions are mutually exclusive; offering both could
    // close a genuine corridor even if each tip pair looks plausible alone.
    const ab1=orient(a.from,a.to,b.from),ab2=orient(a.from,a.to,b.to);
    const ba1=orient(b.from,b.to,a.from),ba2=orient(b.from,b.to,a.to);
    return ab1*ab2<0&&ba1*ba2<0;
  };
  for(const {candidate} of proposals){
    if(output.some(other=>conflicts(other,candidate)||other.kind===candidate.kind&&
      Math.hypot(other.from.x-candidate.from.x,other.from.y-candidate.from.y)+
      Math.hypot(other.to.x-candidate.to.x,other.to.y-candidate.to.y)<4))continue;
    output.push(candidate);
    if(output.length>=24)break;
  }
  return output;
}


/** Send only the small neighborhood needed by the local review worker. */
export function cropGapNeighborhood(graph:GapNeighborhood,at:Point,reach:number,manual:Walls){
  const radius=Math.max(3,Math.min(32,Math.round(reach))),pad=radius*2+8;
  const x=Math.max(0,Math.floor(at.x)-pad),y=Math.max(0,Math.floor(at.y)-pad);
  const width=Math.max(1,Math.min(graph.width,Math.floor(at.x)+pad+1)-x);
  const height=Math.max(1,Math.min(graph.height,Math.floor(at.y)+pad+1)-y);
  const walls=new Uint8Array(width*height),bridges=new Uint8Array(width*height);
  for(let row=0;row<height;row++){
    const start=(y+row)*graph.width+x;
    walls.set(graph.walls.subarray(start,start+width),row*width);
    bridges.set(graph.bridges.subarray(start,start+width),row*width);
  }
  const shift=(p:Point)=>({x:p.x-x,y:p.y-y});
  const inside=(p:Point)=>p.x>=x&&p.y>=y&&p.x<x+width&&p.y<y+height;
  const candidates=graph.candidates.filter(g=>inside(g.from)&&inside(g.to))
    .map(g=>({...g,...(g.path?{path:g.path.map(shift)}:{}),from:shift(g.from),to:shift(g.to)}));
  return {x,y,graph:{width,height,walls,bridges,candidates},point:shift(at),reach:radius,
    manual:manual.map(edit=>({...edit,points:edit.points.map(shift)}))};
}

/** Review automatic repairs as well as uncommitted gaps. The strict
 * automatic repair algorithm and its existing tests remain unchanged. */
export function inspectLocalGaps(graph:GapNeighborhood,at:Point,reach:number,manual:Walls):GapCandidate[]{
  const {width,height,walls,bridges}=graph;
  const radius=Math.max(3,Math.min(32,Math.round(reach))),extent=radius+3;
  const inside=(x:number,y:number)=>x>=0&&y>=0&&x<width&&y<height;
  const ink=(x:number,y:number)=>inside(x,y)&&!!walls[y*width+x]&&!bridges[y*width+x];
  const blocked=(x:number,y:number)=>!inside(x,y)||!!walls[y*width+x];
  const rejected=new Set<number>();
  // Rasterize the full rejected path, not only its endpoints. Later explicit
  // manual additions may supersede a rejection, but automatic guesses cannot.
  for(const edit of manual){
    if(edit.remove&&!edit.preserveInk)continue;
    for(let i=0;i<edit.points.length;i++){
      const a=edit.points[Math.max(0,i-1)]!,b=edit.points[i]!;
      const steps=Math.max(1,Math.ceil(Math.max(Math.abs(b.x-a.x),Math.abs(b.y-a.y))*2));
      for(let k=0;k<=steps;k++){
        const x=Math.floor(a.x+(b.x-a.x)*k/steps),y=Math.floor(a.y+(b.y-a.y)*k/steps);
        if(!inside(x,y))continue;
        if(edit.remove)rejected.add(y*width+x);else rejected.delete(y*width+x);
      }
    }
  }
  const distanceTo=(g:GapCandidate)=>{
    if(g.path)return Math.min(...g.path.map(p=>Math.hypot(p.x-at.x,p.y-at.y)));
    const dx=g.to.x-g.from.x,dy=g.to.y-g.from.y,len=dx*dx+dy*dy;
    const t=len?Math.max(0,Math.min(1,((at.x-g.from.x)*dx+(at.y-g.from.y)*dy)/len)):0;
    return Math.hypot(at.x-g.from.x-dx*t,at.y-g.from.y-dy*t);
  };
  const cells=(g:GapCandidate,visit:(x:number,y:number)=>boolean)=>{
    if(g.path)return g.path.every(p=>visit(p.x,p.y));
    const dx=g.to.x-g.from.x,dy=g.to.y-g.from.y,steps=Math.max(Math.abs(dx),Math.abs(dy));
    for(let i=1;i<steps;i++)if(!visit(Math.round(g.from.x+dx*i/steps),Math.round(g.from.y+dy*i/steps)))return false;
    return true;
  };
  const validRejection=(g:GapCandidate)=>cells(g,(x,y)=>inside(x,y)&&!rejected.has(y*width+x));
  const automatic=graph.candidates.filter(g=>g.length<=radius&&distanceTo(g)<=radius*.8+1&&validRejection(g))
    .map(g=>({...g,review:'automatic' as const}));
  const likely=suggestLocalGaps(graph,at,reach,manual).filter(validRejection)
    .map(g=>({...g,review:'likely' as const}));
  const proposals:GapCandidate[]=[...automatic,...likely];
  // Conservative cap search for wide strokes, diagonal and corner gaps. A
  // cap must have ink extending inward farther than across the stroke. This
  // excludes the sides of parallel strokes and genuine junctions.
  const dirs=[[-1,0],[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1]] as const;
  type Cap={p:Point;out:Point};
  const caps:Cap[]=[];
  const run=(x:number,y:number,dx:number,dy:number,limit:number)=>{
    let n=0;while(n<limit&&ink(x+dx*(n+1),y+dy*(n+1)))n++;return n;
  };
  for(let y=Math.max(0,Math.floor(at.y-extent));y<=Math.min(height-1,Math.ceil(at.y+extent));y++){
    for(let x=Math.max(0,Math.floor(at.x-extent));x<=Math.min(width-1,Math.ceil(at.x+extent));x++){
      if(!ink(x,y))continue;
      const neighbors=dirs.map(([dx,dy])=>ink(x+dx,y+dy));
      const branches=neighbors.filter((v,i)=>v&&!neighbors[(i+7)%8]).length;
      if(branches!==1)continue;
      for(const [dx,dy] of dirs){
        if(blocked(x+dx,y+dy))continue;
        const depth=run(x,y,-dx,-dy,Math.min(18,radius+6));
        const breadth=1+run(x,y,-dy,dx,12)+run(x,y,dy,-dx,12);
        if(depth<Math.max(2,breadth+1))continue;
        const inwardX=x-dx,inwardY=y-dy;
        // Cap centers are favored over the long outer edges of wide strokes.
        const sideA=run(inwardX,inwardY,-dy,dx,12),sideB=run(inwardX,inwardY,dy,-dx,12);
        if(Math.abs(sideA-sideB)>Math.max(1,Math.floor((sideA+sideB)/3)))continue;
        caps.push({p:{x,y},out:{x:dx,y:dy}});
      }
    }
  }
  caps.sort((a,b)=>Math.hypot(a.p.x-at.x,a.p.y-at.y)-Math.hypot(b.p.x-at.x,b.p.y-at.y));
  // Bound worst-case work on very noisy 4K artwork.
  const nearby=caps.slice(0,256);
  const confirmations:Array<{gap:GapCandidate;score:number}>=[];
  for(let i=0;i<nearby.length;i++)for(let j=i+1;j<nearby.length;j++){
    const a=nearby[i]!,b=nearby[j]!,dx=b.p.x-a.p.x,dy=b.p.y-a.p.y,len=Math.hypot(dx,dy);
    if(len<1.99||len>radius+1)continue;
    const faceA=(a.out.x*dx+a.out.y*dy)/(Math.hypot(a.out.x,a.out.y)*len);
    const faceB=-(b.out.x*dx+b.out.y*dy)/(Math.hypot(b.out.x,b.out.y)*len);
    if(faceA<.55||faceB<.55)continue;
    const gap:GapCandidate={from:a.p,to:b.p,length:len-1,kind:'near',review:'confirm'};
    const distance=distanceTo(gap);
    if(distance>Math.min(6,radius*.7+1)||!validRejection(gap))continue;
    if(!cells(gap,(x,y)=>{
      if(blocked(x,y))return false;
      // Third strokes in the middle of a gap invalidate the proposal.
      if(Math.hypot(x-a.p.x,y-a.p.y)>2&&Math.hypot(x-b.p.x,y-b.p.y)>2){
        for(let yy=y-1;yy<=y+1;yy++)for(let xx=x-1;xx<=x+1;xx++)if(blocked(xx,yy))return false;
      }
      return true;
    }))continue;
    confirmations.push({gap,score:distance*2+len+(2-faceA-faceB)*4});
  }
  confirmations.sort((a,b)=>a.score-b.score);
  const close=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)<=2;
  const cross=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const conflict=(a:GapCandidate,b:GapCandidate)=>
    [a.from,a.to].some(p=>[b.from,b.to].some(q=>close(p,q)))||
    cross(a.from,a.to,b.from)*cross(a.from,a.to,b.to)<0&&cross(b.from,b.to,a.from)*cross(b.from,b.to,a.to)<0;
  proposals.sort((a,b)=>(a.review==='automatic'?0:1)-(b.review==='automatic'?0:1)||distanceTo(a)-distanceTo(b));
  const output:GapCandidate[]=[];
  for(const gap of [...proposals,...confirmations.map(x=>x.gap)]){
    if(output.some(g=>conflict(g,gap)))continue;
    output.push(gap);
    if(output.length>=24)break;
  }
  return output;
}

export function sharedBoundary(graph:RegionGraph,first:number,second:number,near?:Point):readonly Point[]{
  if(first===second||first<1||second<1||first>graph.count||second>graph.count)
    throw Error('隣り合う二つの領域を選んでください。');
  const {width,height,labels}=graph;
  let best=Infinity,result:readonly Point[]=[];
  const scan=(start:number,step:number,length:number)=>{
    let last=0,at=start;
    for(let j=0;j<length;j++){
      const i=start+j*step,id=labels[i]!;
      if(!id)continue;
      if((last===first&&id===second)||(last===second&&id===first)){
        const span=(i-at)/step-1;
        if(span>0){
          const from=at+step,to=i-step;
          const a={x:from%width,y:Math.floor(from/width)},b={x:to%width,y:Math.floor(to/width)};
          const score=span+(near?Math.hypot((a.x+b.x)/2-near.x,(a.y+b.y)/2-near.y)*.05:0);
          if(score<best){best=score;result=[a,b];}
        }
      }
      last=id;at=i;
    }
  };
  for(let y=0;y<height;y++)scan(y*width,1,width);
  for(let x=0;x<width;x++)scan(x,width,height);
  if(!result.length)throw Error('二つの領域の共通境界を見つけられませんでした。境界を手でなぞってください。');
  return result;
}
