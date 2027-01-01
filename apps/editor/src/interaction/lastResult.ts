import {CanonicalBuilder,type StrokeRecord} from '@illustro/brush-rt';
import type {ArtworkGuide} from '@illustro/core';
import type {RGB} from '../color/model';

/** Rebuild commands with the original pressure, time, seed, device and release. */
export function restyleStroke(record:StrokeRecord,color:RGB|null,opacity:number|null,size?:number){
 if(record.version!==3)throw Error('この形式の筆は設定を取り出して描き直してください。');
 const brush=structuredClone(record.foundation);
 if(size!==undefined&&Number.isFinite(size)&&size>=brush.limits.size[0]&&size<=brush.limits.size[1])brush.size=size;
 if(color)brush.color=[color.r,color.g,color.b];
 if(opacity!==null)brush.opacity=opacity;
 const b=new CanonicalBuilder(brush,[...record.seed],record.fast,record.context);
 for(const point of record.raw)b.accept(point);
 if(record.releaseInput)b.release(record.releaseInput);
 b.finish();return b.record();
}

export function lineGuide(record:StrokeRecord):ArtworkGuide{
 const first=record.raw[0]!;
 const end=record.version===3&&(record.context.stabilizationGeometry==='freehand-v2'||record.context.stabilizationGeometry==='freehand-v3')
   ?record.geometry.at(-1)!:record.raw.at(-1)!;
 const dx=end.x-first.x,dy=end.y-first.y;
 if(Math.hypot(dx,dy)<1)throw Error('始点と終点の離れた線を選んでください。');
 return {id:crypto.randomUUID(),kind:'straight',name:'一筆の定規',origin:{x:first.x,y:first.y},
   angle:Math.atan2(dy,dx)*180/Math.PI,activeAxis:0,vanishing:[{x:end.x,y:end.y},{x:first.x,y:first.y}],rx:120,ry:72,
   spacing:32,strength:1,range:24,enabled:true,locked:false,applyEraser:false};
}
