import type {ArtworkGuide,EditablePath} from '@illustro/core';
import {renderArtwork} from './render';
import {axes,family,handles} from './rulerGeometry';

type Size={width:number;height:number};
export type Preset=Size&({kind:'guides';guides:readonly ArtworkGuide[]}|{kind:'shape';path:EditablePath});

/** Render the saved coordinates in the original aspect ratio. Keep hairlines readable. */
export function presetSample(canvas:HTMLCanvasElement,value:Preset){
  const {width,height}=value,scale=Math.min(152/width,92/height);
  const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
  if(value.kind==='shape'){
    const path=value.path;
    renderArtwork({...path,width:path.width?Math.max(path.width,1.6/scale):0},
      {width,height,outputWidth:w,outputHeight:h},canvas);
    return;
  }
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d')!;
  const extent=Math.hypot(width,height);
  ctx.scale(scale,scale);ctx.lineWidth=1.7/scale;
  for(const guide of value.guides){
    ctx.strokeStyle=guide.color??'#2478aa';
    const kind=family(guide.kind),{x,y}=guide.origin;
    ctx.beginPath();
    if(kind==='ellipse'){
      ctx.ellipse(x,y,guide.rx,guide.kind==='circle'?guide.rx:guide.ry,guide.angle*Math.PI/180,0,2*Math.PI);
    }else if(kind.startsWith('perspective')){
      for(const point of handles(guide,scale)){
        for(const [tx,ty] of [[0,0],[width,0],[0,height],[width,height]] as const){
          ctx.moveTo(point.x,point.y);ctx.lineTo(tx,ty);
        }
      }
    }else{
      for(const angle of axes(guide)){
        const dx=Math.cos(angle),dy=Math.sin(angle),count=kind==='grid'||guide.kind==='parallel'?8:0;
        const gap=Math.max(guide.spacing,12/scale);
        for(let i=-count;i<=count;i++){
          const cx=x-i*gap*dy,cy=y+i*gap*dx;
          ctx.moveTo(cx-dx*extent,cy-dy*extent);ctx.lineTo(cx+dx*extent,cy+dy*extent);
        }
      }
    }
    ctx.stroke();
  }
}
