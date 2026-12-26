import type {LayerId} from '@illustro/core';
import type {EditorController} from '../controller';
import type {Point} from '../canvasView';
import {compositeWhiteBackdrop} from '../logicalWhitePixel';
import {averageSampledPixels,type SampleTransparency} from './sampleAverage';

export type SampleSource='composite'|'layer'|'specific';
export type EyedropperOptions=Readonly<{
  source:SampleSource;
  layerId:LayerId|null;
  diameter:1|3|5;
  transparency:SampleTransparency;
}>;
type Phase='preview'|'commit';
type Color=readonly number[]|null;
type Reading={phase:Phase;cancelled:boolean};
type SampleObserver=(rgba:Color,phase:Phase|'cancel',point:Point|null)=>void;

/** At most one GPU read at once. Coalesce previews and retain the latest
 * released point separately so the next hover cannot erase a release. */
export class CanvasSampler{
  private preview:Point|null=null;
  private commit:Point|null=null;
  private reading:Reading|null=null;
  private disposed=false;

  constructor(private read:(point:Point)=>Promise<Color>,private notify:SampleObserver,private failed:(text:string)=>void){}

  get pendingCommit(){return this.commit!==null||this.reading?.phase==='commit'&&!this.reading.cancelled;}

  request(point:Point,phase:Phase){
    if(this.disposed)return;
    if(phase==='commit'){this.commit=point;this.preview=null;}
    else this.preview=point;
    if(!this.reading)void this.flush();
  }

  private async flush(){
    while(this.commit||this.preview){
      const phase:Phase=this.commit?'commit':'preview',point=this.commit??this.preview!;
      if(this.commit)this.commit=null;
      else this.preview=null;
      const current:Reading={phase,cancelled:false};
      this.reading=current;
      let rgba:Color=null;
      try{rgba=await this.read(point);}
      catch(error){
        if(!current.cancelled)this.failed('色を取得できませんでした。'+(error instanceof Error?error.message:String(error)));
      }finally{this.reading=null;}
      if(current.cancelled||phase==='preview'&&(this.commit||this.preview))continue;
      this.notify(rgba,phase,point);
      // A notification may synchronously begin the next read.
      if(this.reading)return;
    }
  }

  cancel(){
    if(this.reading)this.reading.cancelled=true;
    this.preview=this.commit=null;
    if(!this.disposed)this.notify(null,'cancel',null);
  }
  dispose(){this.disposed=true;this.cancel();}
}

export type SampleRenderer={
  backend?:unknown;
  readPixel:(x:number,y:number,key:string|null)=>Promise<Color>;
  readPixelArea?:(x:number,y:number,width:number,height:number,key:string|null)=>Promise<Uint8Array>;
};

/** Resolve the layer, logical white and source once for the entire read.
 * The legacy fallback must never mix two layers inside one averaged color. */
export async function readCanvasSample(point:Point,options:EyedropperOptions,
  controller:EditorController,host:SampleRenderer|null,soloId:LayerId|null):Promise<Color>{
  const {source,layerId,diameter,transparency:mode}=options;
  const x=Math.floor(point.x),y=Math.floor(point.y);
  const {width:canvasWidth,height:canvasHeight}=controller.document.root;
  if(x<0||y<0||x>=canvasWidth||y>=canvasHeight||diameter===1&&!host?.backend)return null;
  const selected=source==='specific'?controller.layers.find(layer=>layer.id===layerId):controller.selectedLayer;
  if(source==='specific'&&!selected)return null;
  if(source!=='composite'&&selected?.baseColor==='white')return [255,255,255,255];
  const key=source==='composite'?null:selected?.surface.descriptor.surfaceId??null;
  const white=source==='composite'?controller.layers.find(layer=>
    layer.baseColor==='white'&&(soloId?soloId===layer.id:layer.visible)&&layer.opacity>0)?.opacity??null:null;
  if(!host)return null;
  if(diameter===1){
    let rgba=await host.readPixel(x,y,key);
    if(!rgba||rgba.length<4)return null;
    if(white!==null)rgba=compositeWhiteBackdrop(rgba,white);
    if(mode==='skip'&&(rgba[3]??0)===0)return null;
    return mode==='white'?compositeWhiteBackdrop(rgba,1):rgba;
  }
  const half=Math.floor(diameter/2),left=Math.max(0,x-half),top=Math.max(0,y-half);
  const width=Math.min(canvasWidth-1,x+half)-left+1;
  const height=Math.min(canvasHeight-1,y+half)-top+1;
  if(host.readPixelArea){
    const bytes=await host.readPixelArea(left,top,width,height,key);
    if(bytes.byteLength!==width*height*4)throw Error('採色用の画素が不足しています。');
    return averageSampledPixels(bytes,mode,white);
  }
  if(!host.backend)return null;
  const sum=[0,0,0,0];let count=0;
  for(let row=top;row<top+height;row++)for(let col=left;col<left+width;col++){
    let pixel=await host.readPixel(col,row,key);
    if(!pixel)continue;
    if(white!==null&&pixel.length>=4)pixel=compositeWhiteBackdrop(pixel,white);
    if(mode==='skip'&&(pixel[3]??0)===0)continue;
    const rgba=mode==='white'?compositeWhiteBackdrop(pixel,1):pixel;
    for(let i=0;i<4;i++)sum[i]=(sum[i]??0)+(rgba[i]??0);
    count++;
  }
  return count?sum.map(value=>Math.min(255,Math.max(0,Math.round(value/count)))):null;
}
