import type {GapCandidate} from './pixels';
import type {Point} from '../transform/geometry';

type Tip=Point & {p:number;dx:number;dy:number;radius:number;tracked:boolean;taper:boolean;near?:Point;far?:Point};
type Route={a:Tip;b?:Tip;end:number;cells:number[];score:number};
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const cross=(x:number,y:number,u:number,v:number)=>x*v-y*u;
const directions=[[1,0],[0,1],[-1,0],[0,-1]] as const;
export const PATH_MARK=173;

// Work only on the binary reference. Neither the layer nor its stroke records
// are modified. Red pixels are corrected brush trajectories, including paths
// retained across transforms. Images without paths use cross sections instead.
export function extendContours(source:Uint8Array,w:number,h:number,walls:Uint8Array,bridges:Uint8Array,
 gap:number,candidates:GapCandidate[],adaptive:boolean,begin=0,end=walls.length,probe?:Point){
 const at=(x:number,y:number)=>x>=0&&y>=0&&x<w&&y<h?y*w+x:-1;
 const path=(p:number)=>p>=0&&walls[p]&&source[p*4]===PATH_MARK&&!source[p*4+1]&&!source[p*4+2];
 const tips:Tip[]=[];
 const point=(p:number)=>({x:p%w,y:Math.floor(p/w)});
 function section(x:number,y:number,u:number,v:number){
  if(!walls[at(x,y)])return;
  let l=0,r=0;
  while(l<40&&walls[at(x-u*(l+1),y-v*(l+1))])l++;
  while(r<40&&walls[at(x+u*(r+1),y+v*(r+1))])r++;
  if(l===40||r===40)return;
  return {offset:(r-l)/2,width:r+l+1};
 }
 function track(p:number,raster=false){
  let prev=-1,current=p,steps=0;
  const start=point(p);
  let near:Point|undefined,mid:Point|undefined;
  for(;steps<(adaptive?26:14);steps++){
   if(steps===5)near=point(current);
   if(steps===14)mid=point(current);
   const {x,y}=point(current);
   let next=-1;
   for(let j=-1;j<=1&&next!==-2;j++)for(let i=-1;i<=1;i++){
    if(!i&&!j)continue;
    const q=at(x+i,y+j);
    if(q===prev||!(raster?walls[q]:path(q)))continue;
    if(!raster&&i&&j&&(path(at(x+i,y))||path(at(x,y+j))))continue;
    if(next>=0){next=-2;break;}
    next=q;
   }
   if(next<0)break;
   prev=current;current=next;
  }
  if(steps<4)return;
  const back=mid??point(current),length=dist(start,back);
  if(length<Math.min(steps,14)*.75)return;
  const dx=(start.x-back.x)/length,dy=(start.y-back.y)/length;
  const u=Math.abs(dx)>Math.abs(dy)?0:1,v=1-u;
  const tip=section(start.x,start.y,u,v),base=section(back.x,back.y,u,v);
  if(!tip||!base)return;
  const radius=Math.floor(tip.width/2);
  // A nearby wall may belong to another stroke across a one-pixel gap.
  let exposed=false;
  for(let i=1;i<=radius+2;i++){
   if(!walls[at(start.x+Math.round(dx*i),start.y+Math.round(dy*i))]){exposed=true;break;}
  }
  if(!exposed)return;
  const unit=(q:Point)=>{
   const d=dist(start,q)||1;
   return {x:(start.x-q.x)/d,y:(start.y-q.y)/d};
  };
  tips.push({...start,p,dx,dy,radius,near:unit(near??back),far:unit(point(current)),tracked:!raster,taper:base.width>tip.width+1});
 }
 function cap(p:number,x:number,y:number,dx:number,dy:number){
  // Sample the middle of the end face, then follow its centre backwards.
  // A continuous side edge cannot be the end face of a narrow brush.
  if(walls[at(x-12*dy,y+12*dx)]&&walls[at(x+12*dy,y-12*dx)]&&
     walls[at(x+dx-12*dy,y+dy+12*dx)]===0&&walls[at(x+dx+12*dy,y+dy-12*dx)]===0)return;
  const face=section(x,y,-dy,dx);
  if(!face||face.offset<0||face.offset>.5)return;
  // A single-pixel staircase often ends an axial run every few pixels.
  // If ink continues one diagonal step forward this is not a free tip.
  if(adaptive&&face.width===1&&(walls[at(x+dx-dy,y+dy+dx)]||walls[at(x+dx+dy,y+dy-dx)]))return;
  let offset=0,depth=0,width=0,body=0;
  for(let d=1;d<=12;d++){
   const n=Math.round(offset),a=x-d*dx-n*dy,b=y-d*dy+n*dx;
   const slice=section(a,b,-dy,dx);
   if(!slice||Math.abs(slice.offset)>1.5||slice.width>face.width+2*d+2)break;
   if(path(at(a-dy*Math.round(slice.offset),b+dx*Math.round(slice.offset))))return;
   offset=n+slice.offset;depth=d;width=slice.width;
   if(d===4)body=offset;
  }
  if(depth<4||width>depth*2+2||Math.abs(offset)>depth||face.width>width+2)return;
  // Estimate the axis in the body, beyond the terminal cap. A round
  // diagonal cap has two cardinal end faces; measuring from either edge
  // biases the angles toward one another, even on parallel lines.
  if(adaptive&&depth>=8){
   const slope=(offset-body)/(depth-4);
   if(Math.abs(slope)<=1.15)offset=depth*slope;
  }
  const len=Math.hypot(depth,offset);
  tips.push({p,x,y,dx:(depth*dx+offset*dy)/len,dy:(depth*dy-offset*dx)/len,
   radius:0,tracked:false,taper:face.width+2<width});
 }
 const search=walls.subarray(0,end);
 for(let p=begin;p<end;p++){
  // The binary wall mask is already in row order. Skip transparent spans
  // without changing tip order, including when a gap crosses a tile seam.
  if(!walls[p]){p=search.indexOf(1,p+1);if(p<0)break;}
  if(bridges[p])continue;
  if(tips.length>(probe?12:8192))return;
  if(path(p)){
   // Interior points on a straight recorded segment have at least two
   // neighbours. Never treat them as endpoints.
   if(!(p%w&&p%w<w-1&&path(p-1)&&path(p+1)||path(p-w)&&path(p+w)))track(p);
   continue;
  }
  const x=p%w,y=Math.floor(p/w);
  if(!x||!y||x===w-1||y===h-1)continue;
  if(walls[p-1]&&walls[p+1]&&walls[p-w]&&walls[p+w])continue;
  // Thin imported diagonal lines may have no axial run of three pixels.
  if(adaptive&&walls[p-1]!+walls[p+1]!+walls[p-w]!+walls[p+w]!+
    walls[p-w-1]!+walls[p-w+1]!+walls[p+w-1]!+walls[p+w+1]! ===1){
   const before=tips.length;
   track(p,true);
   if(tips.length>before)continue;
  }
  for(const [dx,dy] of directions){
   const d=dx+dy*w;
   if(!walls[p+d]&&walls[p-d]&&(adaptive||walls[at(x-3*dx,y-3*dy)]))cap(p,x,y,dx,dy);
  }
 }
 if(!tips.length)return true;
 // The small outside-island check only needs a proof that no route
 // can be proposed. Preserve the original binning and floating point
 // rounding in canvas coordinates, even on a cropped reference.
 const ox=probe?.x??0,oy=probe?.y??0;
 let proposed=false;
 const routes:Route[]=[];
 const reach=(a:Tip)=>adaptive?Math.min(48,gap+Math.min(gap,a.radius)):gap;
 const bins=new Map<string,Tip[]>();
 function propose(a:Tip,b:Tip|undefined,end:number,via:Point[],score:number){
  if(probe){proposed=true;return;}
  const cells:number[]=[];
  let prev:Point=a,entered=false;
  const target=point(end);
  for(const next of [...via,target]){
   const n=Math.ceil(dist(prev,next)*2);
   for(let j=1;j<=n;j++){
    const x=Math.round(prev.x+(next.x-prev.x)*j/n),y=Math.round(prev.y+(next.y-prev.y)*j/n);
    const q=at(x,y);
    if(q<0||bridges[q])return;
    if(walls[q]&&cells.length){
     const d=Math.hypot(x-target.x,y-target.y);
     // A diagonal contact with the tip completes an eight-connected
     // contour even if the last subpixel step grazes a transparent corner.
     if(adaptive&&b&&next===target&&d<1.5)break;
     if(d>(b?.radius??0)+1.5)return;
    }
    if(walls[q]){
     if(cells.length)entered=true;
    }else{
     if(entered)return;
     if(cells.at(-1)!==q)cells.push(q);
    }
   }
   prev=next;
  }
  if(!cells.length)return;
  if(adaptive){
   // Test a temporary cut locally. A short path around it means the cut
   // cannot separate these sides. Stop early in large open regions.
   const middle=cells[cells.length>>1]!,x=middle%w,y=Math.floor(middle/w);
   const vx=end%w-a.x,vy=Math.floor(end/w)-a.y;
   const across=Math.abs(vx)>Math.abs(vy)?w:1;
   if(across===w?y>0&&y<h-1:x>0&&x<w-1){
    const left=middle-across,right=middle+across;
    if(!walls[left]&&!walls[right]&&!cells.includes(left)&&!cells.includes(right)){
     const cut=new Set(cells),limit=Math.min(64,8+cells.length*2);
     const area=(start:number,other:number)=>{
      const queue=[start],seen=new Set([start]);
      for(let i=0;i<queue.length&&queue.length<limit;i++){
       const p=queue[i]!,col=p%w;
       for(const q of [p-w,p+w,col?p-1:-1,col<w-1?p+1:-1]){
        if(q===other)return 0;
        if(q<0||q>=walls.length||walls[q]||cut.has(q)||seen.has(q))continue;
        seen.add(q);queue.push(q);
       }
      }
      return queue.length;
     };
     const smaller=Math.min(area(left,right),area(right,left));
     // A second gap may be closed by another proposal, so penalize
     // local bypasses instead of rejecting multi-break contours.
     if(smaller<limit)score+=cells.length*(1-smaller/limit);
    }
   }
  }
  routes.push({a,...(b?{b}:{}),end,cells,score});
 }
 function pair(a:Tip,b:Tip){
  const x=b.x-a.x,y=b.y-a.y,d=Math.hypot(x,y);
  const r=Math.max(reach(a),reach(b)),empty=d-a.radius-b.radius-1;
  if(d<2||empty>r*(adaptive?1.6:1))return;
  const dot=a.dx*b.dx+a.dy*b.dy;
  const toward=(x*a.dx+y*a.dy)/d,back=-(x*b.dx+y*b.dy)/d;
  if(empty>r&&(dot<=.25||toward<.16||back<.16))return;
  const score=empty+Math.max(0,empty-r)+(a.tracked&&b.tracked?0:1);
  // Opposing tangents: cubic Hermite interpolation preserves a curved outline.
  if(dot<-.55&&toward>.78&&back>.78){
   const via:Point[]=[];
   for(let i=1;i<8;i++){
    const t=i/8,u=1-t,k=t*t*(3-2*t);
    via.push({x:a.x+x*k+d*u*t*(u*a.dx+t*b.dx),y:a.y+y*k+d*u*t*(u*a.dy+t*b.dy)});
   }
   propose(a,b,b.p,via,score);return;
  }
  // Rays must meet in front of BOTH ends. Only converging pairs may
  // project far past the opening, keeping a pointed lock of hair pointed.
  const det=cross(a.dx,a.dy,b.dx,b.dy);
  if(adaptive&&Math.abs(dot)<.48&&empty<=r&&Math.max(toward,back)>.94){
   // A corner in which only one stroke stopped short. The other reaches
   // the junction already, so an exact forward-ray test would reject it.
   const side=Math.min(Math.abs(cross(x,y,a.dx,a.dy)),Math.abs(cross(x,y,b.dx,b.dy)));
   if(side<=1.5+Math.max(a.radius,b.radius)){
    propose(a,b,b.p,[],score+1+side);return;
   }
  }
  if(Math.abs(det)<.12||toward<.025||back<.025)return;
  const t=cross(x,y,b.dx,b.dy)/det,s=cross(x,y,a.dx,a.dy)/det;
  const limit=r*(dot>.25?(a.taper||b.taper?4:3):1.5)+1;
  if(t<=0||s<=0||t>limit+a.radius||s>limit+b.radius)return;
  propose(a,b,b.p,[{x:a.x+t*a.dx,y:a.y+t*a.dy}],score+.12*(t+s));
 }
 // A short fan finds the nearest exposed edge even when the fitted tangent
 // just misses it. Require ink on both sides, not a second parallel tip.
 function nearby(a:Tip){
  const seen=new Set<number>();
  const max=Math.min(4,reach(a));
  const ray=(dx:number,dy:number,range:number,bias:number,offset=0)=>{
   let first=0;
   for(let i=1;i<=range+a.radius+2;i++){
    const x=Math.round(a.x+ox+i*dx-offset*dy)-ox,y=Math.round(a.y+oy+i*dy+offset*dx)-oy,q=at(x,y);
    if(q<0)return;
    if(!walls[q]){first||=i;continue;}
    if(!first)continue;
    const space=i-first;
    if(space>range||first>a.radius+2||seen.has(q))return;
    const vx=x-a.x,vy=y-a.y,d=Math.hypot(vx,vy);
    if(d<2||(vx*a.dx+vy*a.dy)<.48*d)return;
    // Look along an actual local diameter of the receiving stroke.
    // Oblique hits need not have support perpendicular to the incoming ray.
    for(const [u,v] of [[3,0],[3,1],[3,2],[3,3],[2,3],[1,3],[0,3],[-1,3],[-2,3],[-3,3],[-3,2],[-3,1]] as const){
     if(Math.abs(u*a.dy-v*a.dx)<.32*Math.hypot(u,v))continue;
     if(!walls[at(x+u,y+v)])continue;
     if(!walls[at(x-u,y-v)]){
      // Rasterizing an oblique stroke can round the two sides of the
      // same diameter in opposite directions. Trace its second half
      // through neighbouring ink instead of accepting a detached fleck.
      const horizontal=Math.abs(u)===3;
      const connected=(k:number)=>{
       const tx=horizontal?u/3:k/3,ty=horizontal?k/3:v/3;
       return Math.abs(tx*a.dy-ty*a.dx)>=.32*Math.hypot(tx,ty)&&
        [1,2,3].every(j=>walls[at(x-Math.round(j*tx),y-Math.round(j*ty))]);
      };
      if(!connected((horizontal?v:u)-1)&&!connected((horizontal?v:u)+1))continue;
     }
     const sx=Math.round(u/3),sy=Math.round(v/3);
     if(!walls[at(x+sx,y+sy)]&&!walls[at(x-sx,y-sy)])continue;
     seen.add(q);
     propose(a,undefined,q,[],space+.5+bias);
     return;
    }
    return;
   }
  };
  ray(a.dx,a.dy,max,0);
  if(a.dx&&a.dy){
   ray(a.dx,a.dy,reach(a),1,.75);
   ray(a.dx,a.dy,reach(a),1,-.75);
  }
  for(const turn of [.35,-.35,.7,-.7,1,-1]){
   const k=Math.hypot(1,turn);
   ray((a.dx-turn*a.dy)/k,(a.dy+turn*a.dx)/k,max,Math.abs(turn));
  }
  if(a.near&&a.far){
   // Bounded extrapolation of the turn between short and long baselines.
   const turn=Math.max(-.45,Math.min(.45,cross(a.far.x,a.far.y,a.near.x,a.near.y)));
   if(Math.abs(turn)>.035){
    const k=Math.hypot(1,turn);
    ray((a.dx-turn*a.dy)/k,(a.dy+turn*a.dx)/k,reach(a),1.5);
   }
  }
 }
 let comparisons=0;
 for(const a of tips){
  if(proposed)return;
  const bx=(a.x+ox)>>7,by=(a.y+oy)>>7;
  for(let x=bx-1;x<=bx+1;x++)for(let y=by-1;y<=by+1;y++){
   for(const b of bins.get(x+','+y)??[]){
    if(++comparisons>250000||routes.length>16384)return;
    pair(a,b);
   }
  }
  const key=bx+','+by,list=bins.get(key)??[];
  list.push(a);bins.set(key,list);
  if(adaptive)nearby(a);
  // Stop at the first stroke. Require ink extending on both sides of
  // the impact, so a glancing hit on a parallel strand cannot seal it.
  let first=0;
  for(let i=1;i<=reach(a)+a.radius+2;i++){
   const x=Math.round(a.x+ox+i*a.dx)-ox,y=Math.round(a.y+oy+i*a.dy)-oy,q=at(x,y);
   if(q<0)break;
   if(!walls[q]){first||=i;continue;}
   if(!first)continue;
   if(i-first>reach(a)||first>a.radius+2)break;
   const side=(sign:number)=>{
    for(let j=0;j<=3;j++)if(walls[at(x+Math.round(a.dx*j-sign*a.dy*3),y+Math.round(a.dy*j+sign*a.dx*3))])return true;
    return false;
   };
   if(side(1)&&side(-1))propose(a,undefined,q,[],i-first+2);
   break;
  }
 }
 if(!routes.length)return !proposed;
 // Label once for both conflict resolution and final contour validation.
 const labels=components(routes,walls,w,begin,end);
 const viable=adaptive&&routes.length<=512&&routes.length>1?
  cycles(routes,labels):null;
 const used=new Set<number>(),selected:Route[]=[];
 for(const route of routes.sort((a,b)=>a.score-b.score)){
  if(viable&&!viable.has(route))continue;
  if(used.has(route.a.p)||used.has(route.end)||route.cells.some(p=>bridges[p]))continue;
  used.add(route.a.p);used.add(route.end);
  selected.push(route);
  for(const p of route.cells)bridges[p]=2;
  if(selected.length+candidates.length>=4096)break;
 }
 for(const route of selected)for(const p of route.cells)bridges[p]=0;
 const closed=cycles(selected,labels);
 for(const route of selected){
  if(!closed.has(route))continue;
  const {a,end,cells}=route;
  for(const p of cells)walls[p]=bridges[p]=1;
  candidates.push({from:{x:a.x,y:a.y},to:point(end),length:cells.length,kind:route.b?'tips':'edge',
   path:cells.map(point)});
 }
}

// Label only ink components touched by a proposal. A bridge is useful iff
// another path connects its ends, possibly through OTHER proposed bridges.
// Eight-connected ink is dual to the four-connected fill.
function components(routes:Route[],walls:Uint8Array,w:number,begin:number,end:number){
 const ids=new Map<number,number>();
 for(const r of routes){walls[r.a.p]=3;walls[r.end]=3;}
 let label=0;
 for(const r of routes)for(const start of [r.a.p,r.end]){
  if(ids.has(start))continue;
  const stack=[start];label++;
  const visit=(q:number)=>{
   if(walls[q]===3)ids.set(q,label);
   walls[q]=2;stack.push(q);
  };
  visit(start);
  while(stack.length){
   const p=stack.pop()!,x=p%w;
   for(let row=p-w;row<=p+w;row+=w)for(let q=row-(x>0?1:0);q<=row+(x<w-1?1:0);q++){
    if(walls[q]===1||walls[q]===3)visit(q);
   }
  }
 }
 for(let i=begin;i<end;i++)if(walls[i]===2)walls[i]=1;
 return ids;
}
function cycles(routes:Route[],ids:Map<number,number>){
 const graph=new Map<number,{to:number;r:Route}[]>();
 for(const r of routes){
  const a=ids.get(r.a.p)!,b=ids.get(r.end)!;
  for(const [from,to] of [[a,b],[b,a]] as const){
   const list=graph.get(from)??[];list.push({to,r});graph.set(from,list);
  }
 }
 const closed=new Set<Route>();
 for(const r of routes){
  const start=ids.get(r.a.p)!,goal=ids.get(r.end)!;
  if(start===goal){closed.add(r);continue;}
  const seen=new Set([start]);
  for(const node of seen){
   for(const edge of graph.get(node)!)if(edge.r!==r&&edge.r.a.p!==r.a.p&&edge.r.end!==r.end&&edge.r.a.p!==r.end&&edge.r.end!==r.a.p)seen.add(edge.to);
   if(seen.has(goal)){closed.add(r);break;}
  }
 }
 return closed;
}
