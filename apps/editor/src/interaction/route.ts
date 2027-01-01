import type {Point} from '../transform/geometry';
export type FillIntent='auto'|'single'|'cross'|'loop';

/** Classify only the gesture. All absolute tolerances are screen pixels. */
export function interpretFill(path:readonly Point[],intent:FillIntent,zoom=1){
 if(intent!=='auto')return intent;
 const first=path[0];
 if(!first)return 'single';
 let extent=0,area2=0,travel=0,prior=first;
 for(const p of path){
  extent=Math.max(extent,Math.hypot(p.x-first.x,p.y-first.y));
  area2+=(prior.x-first.x)*(p.y-first.y)-(prior.y-first.y)*(p.x-first.x);
  travel+=Math.hypot(p.x-prior.x,p.y-prior.y);
  prior=p;
 }
 if(extent*zoom<6)return 'single';
 // A retraced stroke encloses little area relative to its length. A narrow
 // but well-closed loop can still pass the screen-space width test.
 if(path.length<4)return 'cross';
 const closed=()=>{
  const threshold=Math.max(24/(zoom*zoom),travel*1.2/zoom);
  if(Math.abs(area2)/2>=threshold)return 'loop';
  // Opposite winding can cancel the two lobes of a figure eight.
  const eight=splitEight(path);
  return eight&&eight.area>=threshold?'loop':'cross';
 };
 const tolerance=Math.max(5/zoom,Math.min(extent*.42,travel*.15));
 if(Math.hypot(prior.x-first.x,prior.y-first.y)<=tolerance)return closed();
 // A short overshoot past the starting point should not undo closure.
 let tail=0;
 for(let i=path.length-1;i>0&&tail<=travel*.14;i--){
  const p=path[i]!,q=path[i-1]!,dx=q.x-p.x,dy=q.y-p.y;
  const length=Math.hypot(dx,dy);
  if(!length)continue;
  const t=Math.max(0,Math.min(1,(travel*.14-tail)/length,
    ((first.x-p.x)*dx+(first.y-p.y)*dy)/(length*length)));
  const distance=Math.hypot(p.x+t*dx-first.x,p.y+t*dy-first.y);
  if(distance<=Math.min(tolerance,Math.max(3/zoom,extent*.08)))return closed();
  tail+=length;
 }
 return 'cross';
}

// Sweep along the wider axis and test only overlapping segment boxes.
// Include vertex crossings and a crossing at the starting point. Ignore
// adjacent edges, retraced segments and tiny hooks at the pen lift.
export function splitEight(points:readonly Point[]){
 let n=points.length;
 const first=points[0];
 if(!first||n<4)return;
 while(n>1&&points[n-1]!.x===first.x&&points[n-1]!.y===first.y)n--;
 if(n<4)return;
 const sums=[0];
 const wedge=(a:Point,b:Point)=>(a.x-first.x)*(b.y-first.y)-(b.x-first.x)*(a.y-first.y);
 let left=first.x,right=left,top=first.y,bottom=top;
 for(let i=0;i<n;i++){
  const a=points[i]!,b=points[(i+1)%n]!;
  sums.push(sums[i]!+wedge(a,b));
  left=Math.min(left,a.x);right=Math.max(right,a.x);
  top=Math.min(top,a.y);bottom=Math.max(bottom,a.y);
 }
 const axis=right-left>=bottom-top?'x':'y';
 const edges=Array.from({length:n},(_,i)=>{
  const a=points[i]!,b=points[(i+1)%n]!;
  return {i,a,b,lo:Math.min(a[axis],b[axis]),hi:Math.max(a[axis],b[axis])};
 }).sort((a,b)=>a.lo-b.lo);
 let budget=32*n;
 for(let k=0;k<n;k++){
  const edge=edges[k]!;
  for(let m=k+1;m<n&&edges[m]!.lo<=edge.hi;m++){
   if(--budget<0)return;
   const other=edges[m]!;
   const [e,f]=edge.i<other.i?[edge,other]:[other,edge];
   const i=e.i,j=f.i;
   if(j===i+1||j-i===n-1)continue;
   const ax=e.b.x-e.a.x,ay=e.b.y-e.a.y,bx=f.b.x-f.a.x,by=f.b.y-f.a.y;
   const det=ax*by-ay*bx;
   if(!det)continue;
   const x=f.a.x-e.a.x,y=f.a.y-e.a.y,t=(x*by-y*bx)/det,u=(x*ay-y*ax)/det;
   if(t<0||t>1||u<0||u>1)continue;
   const hit={x:e.a.x+t*ax,y:e.a.y+t*ay};
   const a=sums[j]!-sums[i+1]!+wedge(hit,e.b)+wedge(f.a,hit),b=sums[n]!-a;
   if(a*b>=0||Math.min(Math.abs(a),Math.abs(b))<.01*Math.max(Math.abs(a),Math.abs(b)))continue;
   return {area:(Math.abs(a)+Math.abs(b))/2,
    loops:[[hit,...points.slice(i+1,j+1)],[hit,...points.slice(j+1,n),...points.slice(0,i+1)]] as const};
  }
 }
}
