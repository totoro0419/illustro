import {isBoundary} from './fill/brushBoundary';
import {CANONICAL_TILE_SIZE,CoreDocument,type DirtyTileHint,type LayerId,type RasterSemanticMutation} from '@illustro/core';
import type {StrokeRecord} from '@illustro/brush-rt';
import type {DocumentPort,DrawingTarget,StrokeCommitResult} from './ports';

type Bounds={x0:number;y0:number;x1:number;y1:number};
type Accum=Bounds&{tileX:number;tileY:number;commands:number[]};
export class EmptyStrokeError extends Error{}
export class CoreStrokeDocumentPort implements DocumentPort{
  constructor(readonly document:CoreDocument,private readonly selectedLayer:()=>LayerId=()=>document.defaultRasterLayerId){}
  target():DrawingTarget{
    const root=this.document.root,layer=root.getLayer(this.selectedLayer());
    if(layer.kind!=='raster'||layer.editable||layer.imageLink||layer.blend?.gradientMap||layer.blend?.adjustment)throw new Error('選択中のレイヤーには描けません。');
    if(root.isLayerContentLocked(layer.id))throw new Error('選択中のレイヤーはロックされています。');
    return Object.freeze({documentId:root.documentId,layerId:layer.id,surfaceId:layer.surface.descriptor.surfaceId,width:root.width,height:root.height,baseRevision:this.document.head});
  }
  async commitStroke(target:DrawingTarget,record:StrokeRecord,additional:readonly StrokeRecord[]=[]):Promise<StrokeCommitResult>{
    const root=this.document.root;if(root.documentId!==target.documentId)throw new Error('描画先の文書が変わりました。');
    if(this.document.head!==target.baseRevision)throw new Error('描画中に作品の状態が変わりました。');
    const layer=root.getLayer(target.layerId);if(layer.kind!=='raster'||layer.surface.descriptor.surfaceId!==target.surfaceId)throw new Error('描画先のレイヤーが変わりました。');
    if(root.isLayerContentLocked(layer.id))throw new Error('描画先のレイヤーはロックされています。');
    const records=[record,...additional],dirtyByRecord:DirtyTileHint[][]=[];
    // This preparation runs on the editor's main thread. Yield before a large
    // stroke can starve later touchstart events until formal completion.
    for(const item of records){
      await shallowRecordGuard(item);
      dirtyByRecord.push(await strokeTilesForCanvas(item,target.width,target.height));
    }
    if(!dirtyByRecord[0]?.length)throw new EmptyStrokeError('確定できる線がありません。');
    // The UI can now process gestures/history between preparation chunks.
    // Revalidate the captured target before starting the single atomic tx.
    if(this.document.head!==target.baseRevision||this.document.root.documentId!==target.documentId)
      throw new Error('描画中に作品の状態が変わりました。');
    const current=this.document.root.getLayer(target.layerId);
    if(current.kind!=='raster'||current.surface.descriptor.surfaceId!==target.surfaceId||this.document.root.isLayerContentLocked(current.id))
      throw new Error('描画先のレイヤーが変わりました。');
    const tx=this.document.begin(current.implicitRaster?'描画レイヤーを作って描く':'Brush stroke');
    tx.activateDrawingLayer(target.layerId);
    let operationKey:StrokeCommitResult['operationKey']|null=null,dirtyTileCount=0;
    for(let i=0;i<records.length;i++){const item=records[i]!,dirty=dirtyByRecord[i]!;
      if(!dirty.length)continue;
      const key=tx.recordRasterOperation(target.layerId,describeStroke(item,i>0),dirty);
      if(i===0)operationKey=key;
      dirtyTileCount+=dirty.length;
    }
    if(!operationKey)throw new Error('確定できる線がありません。');
    const receipt=tx.commit();return Object.freeze({revisionId:receipt.revision.id,operationKey,dirtyTileCount,persistence:receipt.persistence});
  }
}
export function describeStroke(record:StrokeRecord,supplemental:boolean):RasterSemanticMutation{
  return {kind:'brush.stroke',schemaVersion:1,parameters:{
     ...(!isBoundary(brushId(record))&&record.preset.blend!=='erase'?{fillBoundary:false}:{}),
    strokeRecord:record,strokeRecordVersion:record.version,engine:record.engine,brushId:brushId(record),
    action:record.preset.blend==='erase'?'erase':'paint',...(supplemental?{seamlessCopy:true}:{})
  },algorithmVersionRefs:[`engine:${record.engine}`,`reconstruction:${record.smoothing}`,`prng:${record.random}`,`stroke-schema:${record.version}`]};
}
async function shallowRecordGuard(record:StrokeRecord){
  if((record.version!==2&&record.version!==3)||record.random!=='philox4x32-10'||!Array.isArray(record.commands)||!Array.isArray(record.raw)||record.raw.length>500000)throw new Error('未対応の線データです。');
  let sliceStarted=performance.now(),lastYieldAt=0;
  for(let i=0;i<record.raw.length;i++){
    if(record.raw[i]?.predicted)throw new Error('予測入力は作品データに確定できません。');
    if((i&255)===255&&(performance.now()-sliceStarted>=3||i-lastYieldAt>=8192)){
      await new Promise<void>(resolve=>setTimeout(resolve,0));
      sliceStarted=performance.now();lastYieldAt=i;
    }
  }
  if('releaseInput' in record&&record.releaseInput?.predicted)throw new Error('予測入力は作品データに確定できません。');
}
function brushId(record:StrokeRecord){return record.version===3?record.foundation.id:record.preset.id;}
export async function strokeTilesForCanvas(record:StrokeRecord,width:number,height:number):Promise<DirtyTileHint[]>{
  const map=new Map<number,Accum>(),size=CANONICAL_TILE_SIZE;
  const columns=Math.ceil(width/size),rows=Math.ceil(height/size);
  let sliceStarted=performance.now(),lastYieldAt=0;
  for(let index=0;index<record.commands.length;index++){
    const c=record.commands[index];
    if(!c||c.length<20||!Number.isFinite(c[0])||!Number.isFinite(c[1])||!Number.isFinite(c[2])||
       !Number.isFinite(c[16])||!Number.isFinite(c[17])||!Number.isFinite(c[18])||!Number.isFinite(c[19]))
      throw new Error('壊れた線データです。');
    const solid=c[19]!>0,r=Math.max(c[2]!/2,c[18]!)*(solid?1:Math.SQRT2)+2;
    const px=c[0]!,py=c[1]!,ax=solid?c[16]!:px,ay=solid?c[17]!:py;
    const x0=Math.min(px,ax)-r,y0=Math.min(py,ay)-r,x1=Math.max(px,ax)+r,y1=Math.max(py,ay)+r;
    if(x1>x0&&y1>y0){
      const left=Math.floor(x0/size),top=Math.floor(y0/size),right=Math.ceil(x1/size),bottom=Math.ceil(y1/size);
      const count=(right-left)*(bottom-top);
      if(!Number.isSafeInteger(count)||count>65536)throw new Error('線の範囲が大きすぎます。');
      // Clip before allocating entries. Preserve first touch and command order.
      for(let y=Math.max(0,top);y<Math.min(rows,bottom);y++)for(let x=Math.max(0,left);x<Math.min(columns,right);x++){
        const key=y*columns+x,entry=map.get(key);
        if(entry){
          entry.x0=Math.min(entry.x0,x0);entry.y0=Math.min(entry.y0,y0);
          entry.x1=Math.max(entry.x1,x1);entry.y1=Math.max(entry.y1,y1);
          entry.commands.push(index);
        }else map.set(key,{tileX:x,tileY:y,x0,y0,x1,y1,commands:[index]});
      }
    }
    // Bound time between input opportunities without accumulating a
    // chain of clamped timers every 256 dabs on a fast processor.
    if((index&63)===63&&(performance.now()-sliceStarted>=3||index-lastYieldAt>=4096)){
      await new Promise<void>(resolve=>setTimeout(resolve,0));
      sliceStarted=performance.now();lastYieldAt=index;
    }
  }
  const result:DirtyTileHint[]=[];
  for(const {tileX,tileY,x0,y0,x1,y1,commands} of map.values()){
    const ox=tileX*size,oy=tileY*size;
    const bounds=Object.freeze({x0:Math.max(0,Math.floor(x0-ox)),y0:Math.max(0,Math.floor(y0-oy)),
      x1:Math.min(size,Math.ceil(x1-ox)),y1:Math.min(size,Math.ceil(y1-oy))});
    result.push(Object.freeze({tileX,tileY,bounds,workUnits:commands.length,commandIndices:Object.freeze(commands)}));
    if((result.length&127)===0&&performance.now()-sliceStarted>=3){
      await new Promise<void>(resolve=>setTimeout(resolve,0));
      sliceStarted=performance.now();
    }
  }
  return result;
}
