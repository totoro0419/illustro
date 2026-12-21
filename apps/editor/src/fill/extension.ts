import type {GapCandidate} from './pixels';
import type {Point} from '../transform/geometry';

type Tip=Point & {p:number;dx:number;dy:number;radius:number;tracked:boolean;taper:boolean};
type Route={a:Tip;b?:Tip;end:number;cells:number[];score:number};
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const cross=(x:number,y:number,u:number,v:number)=>x*v-y*u;
const directions=[[1,0],[0,1],[-1,0],[0,-1]] as const;
export const PATH_MARK=173;

// Work only on the binary reference. Neither the layer nor its stroke records
// are modified. Red pixels are corrected brush trajectories, including paths
// retained across transforms. Images without paths use cross sections instead.
export function extendContours(source:Uint8Array,w:number,h:number,walls:Uint8Array,bridges:Uint8Array,
 gap:number,candidates:GapCandidate[],adaptive:boolean){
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
 function track(p:number){
  let prev=-1,current=p,steps=0;
  const start=point(p);
  for(;steps<14;steps++){
   const {x,y}=point(current);
   let next=-1;
   for(let j=-1;j<=1&&next!==-2;j++)for(let i=-1;i<=1;i++){
    if(!i&&!j)continue;
    const q=at(x+i,y+j);
    if(q===prev||!path(q))continue;
    if(i&&j&&(path(at(x+i,y))||path(at(x,y+j))))continue;
    if(next>=0){next=-2;break;}
    next=q;
   }
   if(next<0)break;
   prev=current;current=next;
  }
  if(steps<4)return;
  const back=point(current),length=dist(start,back);
  if(length<steps*.75)return;
  const dx=(start.x-back.x)/length,dy=(start.y-back.y)/length;
  const u=Math.abs(dx)>Math.abs(dy)?0:1,v=1-u;
  const tip=section(start.x,start.y,u,v),base=section(back.x,back.y,u,v);
  if(!tip||!base)return;
  const radius=Math.floor(tip.width/2);
  // End of an internal path or an intersection, not an exposed cap.
  const probe=radius+2;
  if(walls[at(start.x+Math.round(dx*probe),start.y+Math.round(dy*probe))])return;
  tips.push({...start,p,dx,dy,radius,tracked:true,taper:base.width>tip.width+1});
 }
 function cap(p:number,x:number,y:number,dx:number,dy:number){
  // Sample the middle of the end face, then follow its centre backwards.
  // A continuous side edge cannot be the end face of a narrow brush.
  if(walls[at(x-12*dy,y+12*dx)]&&walls[at(x+12*dy,y-12*dx)]&&
     walls[at(x+dx-12*dy,y+dy+12*dx)]===0&&walls[at(x+dx+12*dy,y+dy-12*dx)]===0)return;
  const face=section(x,y,-dy,dx);
  if(!face||face.offset<0||face.offset>.5)return;
  let offset=0,depth=0,width=0;
  for(let d=1;d<=12;d++){
   const n=Math.round(offset),a=x-d*dx-n*dy,b=y-d*dy+n*dx;
   const slice=section(a,b,-dy,dx);
   if(!slice||Math.abs(slice.offset)>1.5||slice.width>face.width+2*d+2)break;
   if(path(at(a-dy*Math.round(slice.offset),b+dx*Math.round(slice.offset))))return;
   offset=n+slice.offset;depth=d;width=slice.width;
  }
  if(depth<4||width>depth*2+2||Math.abs(offset)>depth||face.width>width+2)return;
  const len=Math.hypot(depth,offset);
  tips.push({p,x,y,dx:(depth*dx+offset*dy)/len,dy:(depth*dy-offset*dx)/len,
   radius:0,tracked:false,taper:face.width+2<width});
 }
 for(let p=0;p<walls.length;p++){
  if(!walls[p]||bridges[p])continue;
  if(tips.length>8192)return;
  if(path(p)){track(p);continue;}
  const x=p%w,y=Math.floor(p/w);
  if(!x||!y||x===w-1||y===h-1)continue;
  if(walls[p-1]&&walls[p+1]&&walls[p-w]&&walls[p+w])continue;
  for(const [dx,dy] of directions){
   const d=dx+dy*w;
   if(!walls[p+d]&&walls[p-d]&&walls[at(x-3*dx,y-3*dy)])cap(p,x,y,dx,dy);
  }
 }
 if(!tips.length)return;
 const routes:Route[]=[];
 const reach=(a:Tip)=>adaptive?Math.min(48,gap+Math.min(gap,a.radius)):gap;
 const bins=new Map<string,Tip[]>();
 function propose(a:Tip,b:Tip|undefined,end:number,via:Point[],score:number){
  const cells:number[]=[];
  let prev:Point=a,entered=false;
  for(const next of [...via,point(end)]){
   const n=Math.ceil(dist(prev,next)*2);
   for(let j=1;j<=n;j++){
    const x=Math.round(prev.x+(next.x-prev.x)*j/n),y=Math.round(prev.y+(next.y-prev.y)*j/n);
    const q=at(x,y);
    if(q<0||bridges[q])return;
    if(walls[q]&&cells.length&&Math.hypot(x-end%w,y-Math.floor(end/w))>(b?.radius??0)+1.5)return;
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
  routes.push({a,...(b?{b}:{}),end,cells,score});
 }
 function pair(a:Tip,b:Tip){
  const x=b.x-a.x,y=b.y-a.y,d=Math.hypot(x,y);
  const r=Math.max(reach(a),reach(b)),empty=d-a.radius-b.radius-1;
  if(empty>r||d<2)return;
  const dot=a.dx*b.dx+a.dy*b.dy;
  const toward=(x*a.dx+y*a.dy)/d,back=-(x*b.dx+y*b.dy)/d;
  const score=empty+(a.tracked&&b.tracked?0:1);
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
  if(Math.abs(det)<.12||toward<.025||back<.025)return;
  const t=cross(x,y,b.dx,b.dy)/det,s=cross(x,y,a.dx,a.dy)/det;
  const limit=r*(dot>.25?(a.taper||b.taper?4:3):1.5)+1;
  if(t<=0||s<=0||t>limit+a.radius||s>limit+b.radius)return;
  propose(a,b,b.p,[{x:a.x+t*a.dx,y:a.y+t*a.dy}],score+.12*(t+s));
 }
 let comparisons=0;
 for(const a of tips){
  const bx=a.x>>7,by=a.y>>7;
  for(let x=bx-1;x<=bx+1;x++)for(let y=by-1;y<=by+1;y++){
   for(const b of bins.get(x+','+y)??[]){
    if(++comparisons>250000||routes.length>16384)return;
    pair(a,b);
   }
  }
  const key=bx+','+by,list=bins.get(key)??[];
  list.push(a);bins.set(key,list);
  // Stop at the first stroke. Require ink extending on both sides of
  // the impact, so a glancing hit on a parallel strand cannot seal it.
  let first=0;
  for(let i=1;i<=reach(a)+a.radius+2;i++){
   const x=Math.round(a.x+i*a.dx),y=Math.round(a.y+i*a.dy),q=at(x,y);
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
 if(!routes.length)return;
 const used=new Set<number>(),selected:Route[]=[];
 for(const route of routes.sort((a,b)=>a.score-b.score)){
  if(used.has(route.a.p)||used.has(route.end)||route.cells.some(p=>bridges[p]))continue;
  used.add(route.a.p);used.add(route.end);
  selected.push(route);
  for(const p of route.cells)bridges[p]=2;
  if(selected.length+candidates.length>=4096)break;
 }
 for(const route of selected)for(const p of route.cells)bridges[p]=0;
 const closed=cycles(selected,walls,w,h);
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
function cycles(routes:Route[],walls:Uint8Array,w:number,h:number){
 if(!routes.length)return new Set<Route>();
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
 for(let i=0;i<walls.length;i++)if(walls[i]===2)walls[i]=1;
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
   for(const edge of graph.get(node)!)if(edge.r!==r)seen.add(edge.to);
   if(seen.has(goal)){closed.add(r);break;}
  }
 }
 return closed;
}
