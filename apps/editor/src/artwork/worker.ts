import type {EditableArtwork,LayerMask} from '@illustro/core';
import {renderArtwork,type MaskProjection} from './render';
import {projectPixelMask} from './pixelMask';
import {ArtworkWorkerFonts,type ArtworkWorkerFont} from './workerFonts';
import {textFontAssetIds} from './textStyles';

export type ArtworkJob={content:EditableArtwork;width:number;height:number;outputWidth:number;outputHeight:number;mask?:LayerMask|null;previewMask?:boolean};
export type ArtworkWorkerJob=ArtworkJob&{projectionId?:number;font?:ArtworkWorkerFont;fonts?:readonly ArtworkWorkerFont[]};
const loadedFonts=new ArtworkWorkerFonts();
let projected:{id:number;size:string;samples:MaskProjection}|null=null;
self.onmessage=async({data}:MessageEvent<ArtworkWorkerJob>)=>{
  try{
    const sources=data.fonts??(data.font?[data.font]:[]);
    const {projectionId:id,width,height,outputWidth:w,outputHeight:h}=data;
    if(id!==undefined){
      const size=[width,height,w,h].join('/');
      const followsMask=data.content.kind==='gradient'&&data.content.follow==='mask';
      if(!(data.previewMask||followsMask)||w*h>1024*1024)throw Error('仮表示の大きさが一致しません。');
      if(data.mask?.shape==='pixels'&&data.mask.enabled){
        projected={id,size,samples:{alpha:projectPixelMask(data.mask,width,height,w,h)}};
      }else if(data.mask!==null||projected?.id!==id||projected.size!==size){
        throw Error('仮表示の選択範囲が一致しません。');
      }
    }else projected=null;
    const samples=projected?.samples;
    const render=()=>renderArtwork(data.content,data,new OffscreenCanvas(1,1),samples);
    let pixels:ReturnType<typeof renderArtwork>;
    if(data.content.kind==='text'&&textFontAssetIds(data.content).length){
      const families=new Set(sources.map(source=>source.family));
      if(textFontAssetIds(data.content).some(id=>!families.has('IllustroFont-'+id)))
        throw Error('文字と描画用フォントが一致しません。');
      const fonts=(self as unknown as {fonts?:FontFaceSet}).fonts;
      if(!fonts||typeof FontFace==='undefined')throw Error('この環境では背景でフォントを読み込めません。');
      pixels=await loadedFonts.withFonts(sources,fonts,render);
    }else pixels=render();
    (self as unknown as Worker).postMessage({pixels},[pixels.buffer]);
  }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};
