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
 const area=Math.abs(area2)/2;
 if(path.length<4||area*zoom*zoom<24||area*zoom<travel*1.2)return 'cross';
 const tolerance=Math.max(5/zoom,Math.min(extent*.42,travel*.15));
 if(Math.hypot(prior.x-first.x,prior.y-first.y)<=tolerance)return 'loop';
 // A short overshoot past the starting point should not undo closure.
 let tail=0;
 for(let i=path.length-1;i>0&&tail<=travel*.14;i--){
  const p=path[i]!,q=path[i-1]!,dx=q.x-p.x,dy=q.y-p.y;
  const length=Math.hypot(dx,dy);
  if(!length)continue;
  const t=Math.max(0,Math.min(1,(travel*.14-tail)/length,
    ((first.x-p.x)*dx+(first.y-p.y)*dy)/(length*length)));
  const distance=Math.hypot(p.x+t*dx-first.x,p.y+t*dy-first.y);
  if(distance<=Math.min(tolerance,Math.max(3/zoom,extent*.08)))return 'loop';
  tail+=length;
 }
 return 'cross';
}
