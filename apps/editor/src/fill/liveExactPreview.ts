import {buildRegions,fillBoundaries,fillMask,type FillSettings} from './pixels';
import type {MaskData} from '../selection/mask';
import type {Point} from '../transform/geometry';

export type LiveFillContext=Readonly<{
 source:Uint8Array;target:Uint8Array|null;width:number;height:number;
 selection:MaskData|null;alphaLocked:boolean;asSelection:boolean;displayColor?:boolean;
}>;
export type FillRangePreview={pixels:Uint8ClampedArray<ArrayBuffer>;width:number;height:number};

// The overlay historically quantized to 112 blue levels, then converted
// those levels to paint opacity on the UI thread. Keep both roundings, but
// write the final native RGBA word while computing coverage in the Worker.
export function previewPalette(context:Pick<LiveFillContext,'displayColor'|'asSelection'>,s:FillSettings){
 const color=context.displayColor&&!context.asSelection&&!s.erase;
 const rgb=color?parseInt(s.color.slice(1),16):0x2ba1ee;
 const bytes=new Uint8ClampedArray(113*4);
 for(let n=0;n<=112;n++){
  const at=n*4;
  bytes[at]=rgb>>16;bytes[at+1]=rgb>>8&255;bytes[at+2]=rgb&255;
  bytes[at+3]=color?Math.round(n*255/112):n;
 }
 return new Uint32Array(bytes.buffer);
}

/** Runs only in the fill worker. Geometry uses the final fill algorithm at the
 * original resolution; only the blue display image is reduced afterwards. */
export class ExactColorFillPreview{
 private regions:ReturnType<typeof buildRegions>|null=null;
 private regionKey='';
 private bridgeKey='';
 private bridges:Uint8Array|undefined;
 constructor(private readonly context:LiveFillContext,
   private readonly lookup?:(source:Uint8Array,w:number,h:number,settings:FillSettings,id?:number)=>ReturnType<typeof buildRegions>,
   private readonly sourceId?:number){}
 render(settings:FillSettings,points:readonly Point[],maxDimension=512){
  const {source,target,width,height,selection,alphaLocked,asSelection}=this.context;
  const closed=settings.method==='line'||settings.method==='lasso-closed';
  const regionKey=settings.tolerance+':'+settings.gap+':'+!!settings.autoGap;
  if(closed&&regionKey!==this.regionKey){
   this.regions=this.lookup?.(source,width,height,settings,this.sourceId)??buildRegions(source,width,height,settings.tolerance,settings.gap,[],true,settings.autoGap);
   this.regionKey=regionKey;
  }
  const key=!closed&&settings.contiguous&&settings.gap?settings.tolerance+':'+settings.gap:'';
  if(key!==this.bridgeKey){
   this.bridges=key?fillBoundaries(source,width,height,settings.tolerance,settings.gap).bridges:undefined;
   this.bridgeKey=key;
  }
  const mask=fillMask(source,width,height,settings,points,closed?this.regions:null,asSelection?null:selection,this.bridges,target);
  const scale=Math.min(1,maxDimension/Math.max(width,height));
  const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
  const pixels=new Uint8ClampedArray(w*h*4);
  const words=new Uint32Array(pixels.buffer),palette=previewPalette(this.context,settings);
  // Average coverage includes thin regions even when no thumbnail sample
  // would land on them. Never flood a reduced source image.
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const x0=Math.floor(x*width/w),x1=Math.floor((x+1)*width/w);
   const y0=Math.floor(y*height/h),y1=Math.floor((y+1)*height/h);
   let coverage=0;
   for(let sy=y0;sy<y1;sy++)for(let sx=x0;sx<x1;sx++){
    const i=sy*width+sx,alpha=target?.[i*4+3]??0;
    if(!asSelection&&(settings.erase?(alphaLocked||!alpha):(alphaLocked&&!alpha)))continue;
    coverage+=mask.alpha[i]!;
   }
   const level=Math.round(coverage/((x1-x0)*(y1-y0))*112/255*(asSelection?1:settings.opacity));
   words[y*w+x]=palette[level]!;
  }
  return {mask,preview:{pixels,width:w,height:h} satisfies FillRangePreview};
 }
}
