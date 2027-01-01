import {indexStrokeCommands} from '../commandTiles';
import {cpuReference,layerMaskTile,TILE,validateRecord,type StrokeRecord} from '@illustro/brush-rt';

import type {PixelLayerMask} from '@illustro/core';
import {renderSelectedStrokeTiles,uniqueTransferableTileBuffers,type RasterWorkerTile} from './tileStroke';
type Pass={selection:PixelLayerMask|null;records:readonly unknown[]};
type Job={width:number;height:number}&(
  ({pixels:Uint8Array}&({alpha?:Uint8Array;records:readonly StrokeRecord[]}|{passes:readonly Pass[]}))
  |{tiles:RasterWorkerTile[];alpha?:Uint8Array;records:readonly StrokeRecord[]}
);
let retainedMask:Uint8Array|null=null,retainedWidth=0,retainedHeight=0;

self.onmessage=({data}:MessageEvent<Job>)=>{
  try{
    const {width,height}=data;
    let alpha:Uint8Array|null=null;
    if('records' in data){
      if(data.alpha){
        if(data.alpha.length!==width*height)throw Error('選択マスクの大きさが作品に一致しません。');
        retainedMask=data.alpha;retainedWidth=width;retainedHeight=height;
      }else if(!retainedMask||retainedWidth!==width||retainedHeight!==height)
        throw Error('選択マスクの再利用情報が失われました。');
      alpha=retainedMask;
    }
    if('tiles' in data){
      const result=renderSelectedStrokeTiles(width,height,alpha!,data.tiles,data.records);
      (self as unknown as Worker).postMessage({tiles:result},result?uniqueTransferableTileBuffers(result):[]);
      return;
    }
    const pixels=data.pixels;
    const passes='passes' in data?data.passes:[{selection:null,records:data.records}];
    let changed=false;
    for(const pass of passes)for(const raw of pass.records){
      const record='passes' in data?validateRecord(raw):raw as StrokeRecord;
      const commandsByTile=indexStrokeCommands(record,width,height);
      if(!commandsByTile)throw Error('筆跡の描画範囲が正しくありません。');
      for(const [key,commands] of commandsByTile){
        const [tx=0,ty=0]=key.split(',').map(Number),x=tx*TILE,y=ty*TILE;
        const w=Math.min(TILE,width-x),h=Math.min(TILE,height-y),mask=new Uint8Array(w*h);
        const tile=pass.selection?layerMaskTile(pass.selection,key):255;
        for(let row=0;row<h;row++){
          const offset=(y+row)*width+x;
          if(alpha)mask.set(alpha.subarray(offset,offset+w),row*w);
          else if(typeof tile==='number')mask.fill(tile,row*w,(row+1)*w);
          else mask.set(tile.subarray(row*TILE,row*TILE+w),row*w);
        }
        if(!mask.some(Boolean))continue;
        const base=new Uint8ClampedArray(w*h*4);
        for(let row=0;row<h;row++){
          const offset=((y+row)*width+x)*4;
          base.set(pixels.subarray(offset,offset+w*4),row*w*4);
        }
        const rendered=cpuReference({...record,commands},w,h,base,mask,x,y);
        if(!rendered.some((value,index)=>value!==base[index]))continue;
        changed=true;
        for(let row=0;row<h;row++)pixels.set(rendered.subarray(row*w*4,(row+1)*w*4),((y+row)*width+x)*4);
      }
    }
    const keep=changed||'passes' in data;
    (self as unknown as Worker).postMessage({pixels:keep?pixels:null},keep?[pixels.buffer as ArrayBuffer]:[]);
  }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};
