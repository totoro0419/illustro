import type {Point} from '../transform/geometry';
export type FillIntent='auto'|'single'|'cross'|'loop';
/** Spatial thresholds are in screen pixels. A return along the same line is not a loop. */
export function interpretFill(path:readonly Point[],intent:FillIntent,zoom=1){
 if(intent!=='auto')return intent;
 const first=path[0],last=path.at(-1);
 if(!first||!last)return 'single';
 let extent=0,area=0,prior=first;
 for(const p of path){
  extent=Math.max(extent,Math.hypot(p.x-first.x,p.y-first.y));
  area+=(prior.x-first.x)*(p.y-first.y)-(prior.y-first.y)*(p.x-first.x);
  prior=p;
 }
 if(extent*zoom<6)return 'single';
 if(path.length>3&&Math.abs(area)*zoom*zoom>80&&Math.hypot(last.x-first.x,last.y-first.y)<=Math.max(6/zoom,extent*.18))return 'loop';
 return 'cross';
}
