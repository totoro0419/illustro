import {validateLayerMask,type LayerMask} from '@illustro/core';
import type {Transform} from './geometry';
import {digestLayerMask,transformLinkedMask} from './mask';

type MaskResult={mask:LayerMask;digest?:string};

async function runMask(source:LayerMask,settings:Transform,width:number,height:number,preview?:AbortSignal):Promise<MaskResult>{
  preview?.throwIfAborted();
  // Position/scale alone is represented by metadata, with no resampling.
  if(source.shape!=='pixels'||width*height<131072||typeof Worker==='undefined'||
    settings.mode==='affine'&&settings.angle%360===0&&!settings.shear&&settings.sx>0&&settings.sy>0){
    const mask=transformLinkedMask(source,settings,width,height);
    return preview?{mask}:{mask,digest:await digestLayerMask(mask)};
  }
  return new Promise<MaskResult>((resolve,reject)=>{
    const worker=new Worker(new URL('./mask.worker.ts',import.meta.url),{type:'module'});
    const close=()=>{preview?.removeEventListener('abort',abort);worker.terminate();};
    const abort=()=>{close();reject(preview?.reason);};
    preview?.addEventListener('abort',abort,{once:true});
    worker.onmessage=({data})=>{
      close();
      if(data.error){reject(Error(data.error));return;}
      try{
        const mask=validateLayerMask(data.mask);
        if(!mask)throw Error('変形後のマスクを確認できません。');
        resolve(preview?{mask}:{mask,digest:data.digest});
      }catch(error){reject(error);}
    };
    worker.onmessageerror=worker.onerror=()=>{close();reject(Error('マスクを変形できません。'));};
    try{worker.postMessage({source,settings,width,height,preview:!!preview});}catch(error){close();reject(error);}
  });
}

export async function prepareLinkedMask(source:LayerMask,settings:Transform,width:number,height:number){
  const {mask,digest}=await runMask(source,settings,width,height);
  if(typeof digest!=='string')throw Error('変形後のマスクを確認できません。');
  return {mask,digest};
}

export async function previewLinkedMask(source:LayerMask,settings:Transform,width:number,height:number,signal:AbortSignal){
  return (await runMask(source,settings,width,height,signal)).mask;
}
