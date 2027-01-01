import {axes,family} from './artwork/rulerGeometry';
import type {ArtworkGuide} from '@illustro/core';
import type {Point} from './canvasView';

/** BRU-010: capture the ruler at pen-down. Multi-axis rulers follow the tip. */
export type RulerKind='straight'|'parallel'|'circle'|'ellipse'|'grid'|'isometric'|'perspective';
export type GuideSettings=Readonly<{enabled:boolean;angle:number;strength:number;applyEraser:boolean;
 kind?:RulerKind;directionMode?:'free'|'snap';x?:number;y?:number;rx?:number;ry?:number;step?:number;
}>;
export type LockedGuide=Readonly<{origin:Point;angle:number;strength:number;ellipse?:Readonly<{rx:number;ry:number}>}>;
export const DEFAULT_GUIDE_SETTINGS:GuideSettings={enabled:false,angle:0,strength:1,applyEraser:false};

export function normalizeGuideSettings(value:Partial<GuideSettings>):GuideSettings{
 const angle=typeof value.angle==='number'&&Number.isFinite(value.angle)?((value.angle%360)+360)%360:0;
 const strength=typeof value.strength==='number'&&Number.isFinite(value.strength)?Math.max(0,Math.min(1,value.strength)):1;
 const basic={enabled:value.enabled===true,angle,strength,applyEraser:value.applyEraser===true};
 const kind=value.kind;
 if(!kind||!['straight','parallel','circle','ellipse','grid','isometric','perspective'].includes(kind))return basic;
 const finite=(n:number|undefined,fallback:number,min:number,max:number)=>typeof n==='number'&&Number.isFinite(n)
   ?Math.max(min,Math.min(max,n)):fallback;
 return {...basic,kind,...(kind==='straight'&&(value.directionMode==='free'||value.directionMode==='snap')?{directionMode:value.directionMode}:{}),x:finite(value.x,0,-16384,16384),y:finite(value.y,0,-16384,16384),
   rx:finite(value.rx,120,1,8192),ry:finite(value.ry,72,1,8192),step:finite(value.step,32,1,4096)};
}

/** Infer the first stroke direction, optionally snapping near 45° increments. */
export function straightHeading(dx:number,dy:number,mode:'free'|'snap'):number{
 const raw=Math.atan2(dy,dx),axis=Math.round(raw/(Math.PI/4))*Math.PI/4;
 return mode==='snap'&&Math.abs(raw-axis)<Math.PI/28?axis:raw;
}

/** Anchor to each stroke's first document point, regardless of zoom or rotation. */
export function lockStraightGuide(origin:Point,settings:GuideSettings,erasing:boolean,bypass=false):LockedGuide|null{
 if(!settings.enabled||settings.strength===0||(erasing&&!settings.applyEraser)||bypass)return null;
 const center={x:settings.x??0,y:settings.y??0},angle=settings.angle*Math.PI/180,strength=settings.strength;
 const x=origin.x-center.x,y=origin.y-center.y;
 if(settings.kind==='circle'||settings.kind==='ellipse'){
   const rx=settings.rx??120,ry=settings.kind==='circle'?rx:settings.ry??72;
   return {origin:center,angle,strength,ellipse:{rx,ry}};
 }
 if(settings.kind==='perspective')return {origin:center,angle:Math.atan2(y,x),strength};
 const possible=settings.kind==='grid'?[angle,angle+Math.PI/2]:
   settings.kind==='isometric'?[angle,angle+Math.PI/3,angle-Math.PI/3]:[angle];
 if(settings.kind==='parallel'||settings.kind==='grid'||settings.kind==='isometric'){
   const step=settings.step??32;
   const candidates=possible.map(a=>{
     const nx=-Math.sin(a),ny=Math.cos(a),distance=x*nx+y*ny,offset=Math.round(distance/step)*step;
     return {origin:{x:center.x+nx*offset,y:center.y+ny*offset},angle:a,strength,error:Math.abs(distance-offset)};
   });
   candidates.sort((a,b)=>a.error-b.error);
   return candidates[0]!;
 }
 return {origin:settings.kind==='straight'?center:{x:origin.x,y:origin.y},angle,strength};
}
export function snapToStraightGuide(point:Point,guide:LockedGuide|null):Point{
 if(!guide)return point;
 const c=Math.cos(guide.angle),s=Math.sin(guide.angle);
 const x=point.x-guide.origin.x,y=point.y-guide.origin.y;
 const dot=x*c+y*s,lateral=-x*s+y*c;
 let snappedX=guide.origin.x+dot*c,snappedY=guide.origin.y+dot*s;
 if(guide.ellipse){
   const {rx,ry}=guide.ellipse,t=Math.atan2(lateral/ry,dot/rx),ex=Math.cos(t)*rx,ey=Math.sin(t)*ry;
   snappedX=guide.origin.x+ex*c-ey*s;snappedY=guide.origin.y+ex*s+ey*c;
 }
 return {x:point.x+(snappedX-point.x)*guide.strength,y:point.y+(snappedY-point.y)*guide.strength};
}

/** The heading is optional: existing pen-down callers may omit it until the first move.
 * A heading can select a perspective axis without changing saved guide settings. */
export function perspectiveAxisForHeading(origin:Point,item:ArtworkGuide,heading:Point):number{
 const candidates=[item.origin,...item.vanishing].slice(0,item.kind==='perspective3'?3:item.kind==='perspective2'?2:1);
 const length=Math.hypot(heading.x,heading.y);
 if(length<2||!Number.isFinite(length))return item.activeAxis;
 let best=item.activeAxis,score=-Infinity;
 for(let index=0;index<candidates.length;index++){
   const center=candidates[index]!,dx=center.x-origin.x,dy=center.y-origin.y,d=Math.hypot(dx,dy);
   if(d<.001)continue;
   // Compare undirected line orientations so movement either way uses the same axis.
   const alignment=Math.abs((dx*heading.x+dy*heading.y)/(d*length));
   if(alignment>score+1e-6){score=alignment;best=index;}
 }
 return best;
}

/** Select one guide per stroke; perspective geometry always passes through pen-down,
 * so do not let its zero projection error hide a nearby ordinary ruler. */
export function lockArtworkGuide(origin:Point,guides:readonly ArtworkGuide[],eraser:boolean,preferred:string|null,heading?:Point){
 let best:Readonly<{guide:LockedGuide;distance:number;name:string;priority:number}>|null=null;
 for(const item of guides){
   if(!item.enabled||!item.strength||(eraser&&!item.applyEraser))continue;
   const perspective=item.kind.startsWith('perspective');
   const axis=perspective&&heading?perspectiveAxisForHeading(origin,item,heading):item.activeAxis;
   const center=perspective?([item.origin,...item.vanishing][axis]??item.origin):item.origin;
   const kind=perspective?'perspective':item.kind as RulerKind;
   const directions=axes(item);
   const score=(a:number)=>heading?Math.abs(Math.cos(a)*heading.x+Math.sin(a)*heading.y):0;
   const direction=directions.reduce((a,b)=>score(b)>score(a)?b:a);
   let guide:LockedGuide|null=guides.length===1&&(family(item.kind)==='straight'||family(item.kind)==='grid')
     ?{origin,angle:direction,strength:1}:lockStraightGuide(origin,{
     enabled:item.enabled,angle:item.angle,strength:1,applyEraser:item.applyEraser,kind,
     x:center.x,y:center.y,rx:item.rx,ry:item.ry,step:item.spacing
   },eraser);
   if(!guide)continue;
   // The saved ellipse defines aspect and tilt only. Scale once in its local frame.
   if(guide.ellipse){
     const {rx,ry}=guide.ellipse,c=Math.cos(guide.angle),s=Math.sin(guide.angle);
     const dx=origin.x-center.x,dy=origin.y-center.y;
     const scale=Math.hypot((dx*c+dy*s)/rx,(-dx*s+dy*c)/ry);
     if(!scale)continue;
     guide={...guide,ellipse:{rx:rx*scale,ry:ry*scale}};
   }
   const snapped=snapToStraightGuide(origin,guide);
   const distance=Math.hypot(snapped.x-origin.x,snapped.y-origin.y);
   if(!perspective&&item.range>0&&distance>item.range)continue;
   const priority=item.id===preferred?0:perspective?2:1;
   if(!best||priority<best.priority||(priority===best.priority&&distance+0.05<best.distance))
     best={guide:{...guide,strength:item.strength},name:item.name,distance,priority};
 }
 return best&&{guide:best.guide,name:best.name,distance:best.distance};
}

// Distances are in CSS pixels, independent of the canvas zoom. Keep the
// current line near the bisector so subpixel noise cannot flip a long stroke.
export function followRulerAxis(previous:LockedGuide,next:LockedGuide,heading:Point,release=false){
 const distance=(a:number)=>Math.abs(heading.y*Math.cos(a)-heading.x*Math.sin(a));
 if(Math.abs(Math.sin(previous.angle-next.angle))<1e-7)return previous;
 return distance(previous.angle)-distance(next.angle)>(release?1e-6:2)?next:previous;
}

// On an axis switch the old trace can be entirely behind the new ray.
// Carry pressure and time along the new segment using travelled distance.
export function reflowRulerSamples<T extends Point>(raw:readonly T[],origin:Point,tip:Point,guide:LockedGuide):T[]{
 const end=snapToStraightGuide(tip,{...guide,strength:1});
 let total=0,previous=origin;
 const lengths=raw.map(p=>{
   total+=Math.hypot(p.x-previous.x,p.y-previous.y);
   previous=p;
   return total;
 });
 total+=Math.hypot(tip.x-previous.x,tip.y-previous.y);
 return raw.map((p,i)=>{
   const fraction=total?lengths[i]!/total:0;
   return {...p,x:p.x+(origin.x+(end.x-origin.x)*fraction-p.x)*guide.strength,
     y:p.y+(origin.y+(end.y-origin.y)*fraction-p.y)*guide.strength};
 });
}
