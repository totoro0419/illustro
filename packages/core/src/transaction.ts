import {validateLayerImageLink,type LayerImageLink} from './layerImageLink';
import {validateArtworkGuides,type ArtworkGuide} from './artworkGuides';
import {validateLineRegions,type LineRegions} from './lineRegions';
import {validateLayerDeformation,type LayerDeformation} from './layerDeformation';
import {validateEditableArtwork,type EditableArtwork} from './editableArtwork';
import {validateLayerBlend,type LayerBlend} from './layerBlend';
import {transformLayerMask,validateLayerMask,type LayerMask} from './layerMask';
import type {LayerComp} from './layerComps';
import {validateLayerGroups,type LayerGroup} from './layerGroups';
import {operationKey,operationKeyText,type LayerId,type OperationKey,type RasterSurfaceId,type TransactionId,type RevisionId} from './ids';
import {rasterLayer,parseLayerColorTag,validateDocumentInfo,type DocumentInfo,type LayerNode} from './model';
import {RasterWorkingSet} from './raster/working';
import {defaultOwnershipTransfer,type Padded} from './raster/store';
import type {CoreDocument} from './coreDocument';
import {commitTransaction,type CommitReceipt} from './commit';
import {CORE_INTERNAL,type CoreInternalToken} from './internal';
import type {SemanticOperationDraft} from './history';
import {CANONICAL_TILE_SIZE,parseTileKey,pixelToTile,tileKey,RasterSurfaceManifest,type DirtyTileHint} from './raster/surface';

export type DocumentGeometryKind='document.crop'|'document.canvas-resize'|'document.image-resize';
export type HistoryLayerFlags=Readonly<{id:LayerId;alphaLocked:boolean;clipSourceId:LayerId|null}>;
type OperationSlot=Readonly<{type:'document-info';info:DocumentInfo}>|Readonly<{type:'artwork-guides';guides:readonly ArtworkGuide[]}>|Readonly<{type:'dimensions';kind:DocumentGeometryKind;width:number;height:number;parameters:Readonly<Record<string,unknown>>}>|Readonly<{type:'working';layerId:LayerId;initial?:true;replace?:true;partial?:true;source?:RevisionId;affineRun?:import('./history').AffineRun;recipe?:Readonly<Record<string,unknown>>}>|Readonly<{type:'metadata';layerId:LayerId}>|Readonly<{type:'structure';layerId:LayerId;surfaceId:RasterSurfaceId;insertIndex:number;name:string}>|Readonly<{type:'reorder';layerId:LayerId;fromIndex:number;toIndex:number}>|Readonly<{type:'groups';action:string;id:LayerId}>|Readonly<{type:'delete';ids:readonly LayerId[]}>|Readonly<{type:'comps';id:LayerId;action:string}>|Readonly<{type:'restore-revision';revisionId:RevisionId;flags:readonly HistoryLayerFlags[]}>|Readonly<{type:'pin-revision';name:string;note:string}>|Readonly<{type:'semantic';draft:SemanticOperationDraft;layerId:LayerId;key:OperationKey;dirtyTiles:readonly DirtyTileHint[]}>;
export type RasterSemanticMutation=Readonly<{kind:string;schemaVersion:number;parameters:Readonly<Record<string,unknown>>;algorithmVersionRefs?:readonly string[];resourceRefs?:SemanticOperationDraft['resourceRefs'];sourceRevisionIds?:readonly RevisionId[];selectionSnapshotRefs?:readonly string[];resultValueRefs?:readonly string[]}>;
/** A small image in document coordinates; avoid creating a transparent full-canvas buffer. */
export type RasterPixelRegion=Readonly<{
  x:number;y:number;width:number;height:number;pixels:Uint8Array|Uint8ClampedArray;
}>;
/** Whole-layer sparse 128px tiles. x/y place the source canvas within the
 * destination; missing tiles are transparent, with no full-canvas buffer. */
export type RasterPixelTiles=Readonly<{
  x:number;y:number;width:number;height:number;tileSize:128;
  tiles:readonly Readonly<{key:string;pixels:Uint8Array}>[];
}>;
/** One row-major entry per canonical 256px RGBA8 block. Null is an
 * explicitly empty block. Unlike ordinary image inputs, this form transfers
 * exclusive ownership immediately, invalidating every exported alias. */
export type RasterBlockTransfer=Readonly<{
  width:number;height:number;blocks:readonly (Uint8Array<ArrayBuffer>|null)[];
}>;
type SnapshotPixels=Uint8Array|Uint8ClampedArray|RasterPixelRegion;
type RasterPixels=SnapshotPixels|RasterPixelTiles;

function validRegion({x,y,width,height,pixels}:RasterPixelRegion,root:{width:number;height:number}){
  return [x,y,width,height].every(Number.isSafeInteger)&&width>0&&height>0&&x>=0&&y>=0&&
    x+width<=root.width&&y+height<=root.height&&pixels.length===width*height*4;
}

// Reject mixed tiles cheaply, then verify every RGBA word before omitting
// the tile allocation. RGB under transparent alpha remains significant.
function uniformRectangle(words:Uint32Array,start:number,stride:number,w:number,h:number,rgba:number){
  if(words[start+w-1]!==rgba||words[start+(h-1)*stride+w-1]!==rgba)return false;
  for(let row=0;row<h;row++,start+=stride){
    for(let i=start,end=start+w;i<end;i++)if(words[i]!==rgba)return false;
  }
  return true;
}

type GeometryPixels=Uint8Array|Uint8ClampedArray;
/** Destination placement, optionally outside the new canvas. Read image
 * resampling in strips; ordinary bounds changes never allocate the padding. */
type GeometryLayer=Readonly<{
  x:number;y:number;width:number;height:number;
  pixels:GeometryPixels|'white'|'base'|((firstRow:number,rowCount:number)=>Promise<GeometryPixels>);
}>;

export class DocumentTransaction{
  private readonly baseValue:RevisionId;private readonly expectedHead:RevisionId;private resultId:RevisionId|undefined;private readonly rootValue;private readonly idValue:TransactionId;private readonly workingValue=new Map<LayerId,RasterWorkingSet>();
  private readonly updatesValue=new Map<LayerId,LayerNode>();private readonly slotsValue:OperationSlot[]=[];private rootOrderValue:LayerId[]|null=null;private groupsValue:readonly LayerGroup[]|null=null;private compsValue:readonly LayerComp[]|null=null;private deletedValue=new Set<LayerId>();private closed=false;private failed=false;private dimensionUpdate:{width:number;height:number}|null=null;
  constructor(private readonly doc:CoreDocument,readonly label:string,replacing?:RevisionId){
    if(!label.trim())throw Error('empty transaction label');
    this.expectedHead=doc.head;
    if(replacing&&replacing!==this.expectedHead)throw Error('stale transaction');
    const original=replacing?doc.currentRevision.parentIds[0]:doc.head;
    if(!original)throw Error('missing original revision');
    this.baseValue=original;this.rootValue=doc.revision(original).root;
    this.idValue=doc._internal(CORE_INTERNAL).ids.transaction();
  }
  get transactionId(){return this.idValue;}get baseRevision(){return this.baseValue;}
  activateDrawingLayer(id:LayerId){
    const layer=this.updatesValue.get(id)??this.rootValue.getLayer(id);
    return !!layer.implicitRaster&&this.meta(id,{implicitRaster:false});
  }
  addRasterLayerAbove(referenceId:LayerId,inheritGroup=true,below=false):LayerId{
    this.open();const reference=this.updatesValue.get(referenceId)??this.rootValue.layers.get(referenceId);if(!reference)throw new Error('missing reference layer');if(reference.kind!=='raster')throw new Error('reference layer is not raster');
    const order=this.rootOrderValue??[...this.rootValue.rootLayerIds],index=order.indexOf(referenceId);if(index<0)throw new Error('reference layer is not in root order');
    const ids=this.doc._internal(CORE_INTERNAL).ids,layerId=ids.layer(),surfaceId=ids.surface();
    if(this.rootValue.layers.get(layerId)||this.updatesValue.has(layerId))throw new Error('duplicate layer id');
    for(const id of order){const layer=this.updatesValue.get(id)??this.rootValue.getLayer(id);if(layer.surface.descriptor.surfaceId===surfaceId)throw new Error('duplicate raster surface id');}
    const name=`Layer ${order.length+1}`,layer=rasterLayer(layerId,surfaceId,reference.surface.descriptor.workingColorSpaceRef,reference.surface.descriptor.sampleEncoding,name),insertIndex=below?index:index+1;
    const next=[...order];next.splice(insertIndex,0,layerId);this.rootOrderValue=next;
    const groups=this.groupsValue??this.rootValue.layerGroups;
    if(inheritGroup&&groups.some(group=>group.members.includes(referenceId))){
      this.editGroups('insert',layerId,groups.map(group=>group.members.includes(referenceId)?{...group,members:[...group.members,layerId]}:group));
    }
    this.updatesValue.set(layerId,layer);this.slotsValue.push(Object.freeze({type:'structure' as const,layerId,surfaceId,insertIndex,name}));return layerId;
  }
  addAdjustmentLayerAbove(referenceId:LayerId,blend:LayerBlend,clipped:boolean){
    if(!blend.adjustment)throw Error('調整の設定を確認してください。');
    const anchor=this.rootValue.getLayer(referenceId),id=this.addRasterLayerAbove(referenceId);
    this.setLayerBlend(id,blend);
    if(clipped){
      const source=this.rootValue.clippingSource(anchor.id)??anchor;
      this.meta(id,{clipSourceId:source.id});
    }
    return id;
  }
  addRasterSnapshotAbove(referenceId:LayerId,pixels:RasterPixels,name:string,copyStyle=false,inheritGroup=true,below=false){
    const root=this.rootValue;
    if('tiles' in pixels){
      if(!Number.isSafeInteger(pixels.x)||!Number.isSafeInteger(pixels.y)||
        !Number.isSafeInteger(pixels.width)||!Number.isSafeInteger(pixels.height)||
        pixels.width<1||pixels.height<1||pixels.x<0||pixels.y<0||
        pixels.x+pixels.width>root.width||pixels.y+pixels.height>root.height||
        pixels.tileSize!==128||CANONICAL_TILE_SIZE%pixels.tileSize)
        throw new Error('貼り付ける区画の大きさ・配置が正しくありません。');
      const seen=new Set<string>(),cols=Math.ceil(pixels.width/pixels.tileSize),rows=Math.ceil(pixels.height/pixels.tileSize);
      for(const tile of pixels.tiles){
        if(!/^\d+,\d+$/.test(tile.key)||seen.has(tile.key)||
          !(tile.pixels instanceof Uint8Array)||tile.pixels.byteLength!==pixels.tileSize*pixels.tileSize*4)
          throw new Error('貼り付ける区画が重複または破損しています。');
        const [tx=NaN,ty=NaN]=tile.key.split(',').map(Number);
        if(!Number.isSafeInteger(tx)||!Number.isSafeInteger(ty)||tx<0||ty<0||tx>=cols||ty>=rows)
          throw new Error('貼り付ける区画が作品の外にあります。');
        seen.add(tile.key);
      }
    }else if('pixels' in pixels){
      if(!validRegion(pixels,root))
        throw new Error('貼り付ける画像の大きさ・配置が正しくありません。');
    }else if(pixels.length!==root.width*root.height*4)
      throw new Error('画像の大きさが作品と一致しません。');
    const id=this.newSnapshotLayer(referenceId,name,copyStyle,inheritGroup,below);
    if('tiles' in pixels)this.seedRasterTiles(id,pixels);
    else this.seedRasterPixels(id,pixels);
    return id;
  }
  /** A materialized layer already owns canonical, immutable RGBA blocks.
   * A clone gets a distinct surface and the usual layer.snapshot operation.
   * RasterWorkingSet copies shared bytes only on a subsequent edit. */
  duplicateResolvedLayer(referenceId:LayerId,name:string){
    this.open();
    const source=this.rootValue.getLayer(referenceId);
    if(this.slotsValue.length||source.baseColor||source.surface.hasMutations()||
      source.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')
      throw Error('確定済みの描画レイヤーを指定してください。');
    const id=this.newSnapshotLayer(referenceId,name,true,true,false);
    const working=new RasterWorkingSet(this.updatesValue.get(id)!.surface,this.doc._internal(CORE_INTERNAL).store);
    for(const [key,value] of source.surface.tiles.entries()){
      if(!value.baseBlockId)continue;
      const [x,y]=parseTileKey(key);
      if(x>=0&&y>=0&&x*CANONICAL_TILE_SIZE<this.rootValue.width&&y*CANONICAL_TILE_SIZE<this.rootValue.height)
        working.changed.set(key,value.baseBlockId);
    }
    if(working.changedTileCount){
      this.workingValue.set(id,working);
      this.slotsValue.push(Object.freeze({type:'working',layerId:id,initial:true}));
    }
    return id;
  }
  private newSnapshotLayer(referenceId:LayerId,name:string,copyStyle:boolean,inheritGroup:boolean,below:boolean){
    const root=this.rootValue;
    const id=this.addRasterLayerAbove(referenceId,inheritGroup,below);
    this.renameLayer(id,name);
    if(copyStyle){
      const source=this.updatesValue.get(referenceId)??root.getLayer(referenceId);
      // The captured pixels already represent the transformed appearance.
      // A deformation can be copied safely because the original revision is
      // immutable. Resolve the implicit source-layer reference explicitly:
      // without this, the clone would incorrectly refer to its own new ID.
      if(source.deformation){
        const deformation=validateLayerDeformation({
          ...source.deformation,sourceLayerId:source.deformation.sourceLayerId??source.id
        });
        if(!deformation||!this.doc.hasRevision(deformation.sourceRevision)||
          !this.doc.revision(deformation.sourceRevision).root.hasLayer(deformation.sourceLayerId!))
          throw new Error('複製元の変形原本が見つかりません。');
        this.meta(id,{deformation});
      }
      this.setLayerOpacity(id,source.opacity);
      this.setLayerVisibility(id,source.visible);
      if(source.colorTag)this.setLayerColorTag(id,source.colorTag);
      if(source.clipSourceId)this.meta(id,{clipSourceId:source.clipSourceId});
      if(source.blend)this.meta(id,{blend:source.blend});
      if(source.vectorMask)this.meta(id,{vectorMask:source.vectorMask});
      if(source.editable)this.meta(id,{editable:source.editable});
    }
    return id;
  }
  pasteRasterLayers(referenceId:LayerId,entries:readonly Readonly<{
    layer:LayerNode;pixels:RasterPixels;mask?:LayerMask|null;editable?:EditableArtwork|null;
    source?:Readonly<{pixels:RasterPixels;mask:LayerMask|null;deformation:LayerDeformation}>;
    strokes?:readonly Readonly<{operation:RasterSemanticMutation;tiles:readonly DirtyTileHint[]}>[];
    regionSource?:Readonly<{pixels:RasterPixels;recipe:LineRegions}>;
  }>[],groups:readonly LayerGroup[]){
    this.open();
    if(!entries.length)throw new Error('貼り付けるレイヤーがありません。');
    const parent=this.rootValue.groupsForLayer(referenceId)[0];
    if(parent){
      const members=new Set(parent.members);
      referenceId=[...this.rootValue.rootLayerIds].reverse().find(id=>members.has(id))??referenceId;
    }
    const originals=new Map<LayerId,LayerId>(),regionSources=new Map<LayerId,LayerId>();
    for(const {layer,source,regionSource} of entries){
      if(layer.deformation&&!source)throw Error('貼り付ける変形の原本がありません。');
      if(layer.lineRegions&&!regionSource)throw Error('貼り付ける線画領域の参照元がありません。');
      if(regionSource){
        const id=this.addRasterSnapshotAbove(referenceId,regionSource.pixels,layer.name.slice(0,4060)+'（参照元の版）',false,false);
        this.meta(id,{visible:false,locked:true,positionLocked:true});
        regionSources.set(layer.id,id);
        referenceId=id;
      }
      if(!source)continue;
      const id=this.addRasterSnapshotAbove(referenceId,source.pixels,layer.name.slice(0,4060)+'（変形原本）',false,false);
      this.meta(id,{visible:false,locked:true,positionLocked:true,vectorMask:validateLayerMask(source.mask)});
      originals.set(layer.id,id);
      referenceId=id;
    }
    if(originals.size||regionSources.size)this.resultId=this.doc._internal(CORE_INTERNAL).ids.revision();
    const ids=new Map<LayerId,LayerId>(),links=new Map<LayerId,LayerImageLink>();
    const corrections=new Map<LayerId,Extract<EditableArtwork,{kind:'path'}>>();
    for(const {layer,pixels,mask,editable,source,strokes,regionSource} of entries){
      const id=this.addRasterSnapshotAbove(referenceId,pixels,layer.name,false,false);
      const clipSourceId=layer.clipSourceId?ids.get(layer.clipSourceId):undefined;
      for(const {operation,tiles} of strokes??[])this.recordRasterOperation(id,operation,tiles);
      const sourceLayerId=originals.get(layer.id);
      const deformation=source&&sourceLayerId&&this.resultId
        ?validateLayerDeformation({...source.deformation,sourceRevision:this.resultId,sourceLayerId}):null;
      const regionSourceId=regionSources.get(layer.id);
      const lineRegions=regionSource&&regionSourceId&&this.resultId?validateLineRegions({
        ...regionSource.recipe,sourceRevision:this.resultId,sources:[regionSourceId],reference:'layer'
      }):null;
      this.meta(id,{
        visible:layer.visible,opacity:layer.opacity,locked:layer.locked,
        colorTag:layer.colorTag??null,positionLocked:layer.positionLocked??false,
        contentLocked:layer.contentLocked??false,alphaLocked:layer.alphaLocked??false,
        vectorMask:validateLayerMask(mask),blend:layer.blend??null,clipSourceId:clipSourceId??null,editable:validateEditableArtwork(editable),...(deformation?{deformation}:{}),...(lineRegions?{lineRegions}:{})
      });
      ids.set(layer.id,id);
      if(layer.imageLink)links.set(id,layer.imageLink);
      if(editable?.kind==='path'&&editable.originalStrokeLayer)corrections.set(id,editable);
      referenceId=id;
    }
    for(const [id,{originalStrokeLayer,...path}] of corrections){
      const newOriginal=ids.get(originalStrokeLayer as LayerId);
      this.setEditableArtwork(id,newOriginal?{...path,originalStrokeLayer:newOriginal}:path);
    }
    for(const [layerId,link] of links){
      if(link.kind!=='instance'){this.meta(layerId,{imageLink:link});continue;}
      const sourceId=ids.get(link.sourceId);
      const {sourceId:_source,...placement}=link;
      this.meta(layerId,{imageLink:sourceId?{...link,sourceId}:{...placement,kind:'embedded'}});
    }
    if(groups.length){
      const makeId=this.doc._internal(CORE_INTERNAL).ids;
      this.editGroups('paste',referenceId,[...this.rootValue.layerGroups,...groups.map(group=>({
        ...group,id:makeId.layer(),
        members:group.members.map(member=>{
          const id=ids.get(member);
          if(!id)throw new Error('コピーしたグループのレイヤーが見つかりません。');
          return id;
        })
      }))]);
    }
    return referenceId;
  }
  setEditableArtwork(id:LayerId,artwork:EditableArtwork|null){
    return this.meta(id,{editable:validateEditableArtwork(artwork)});
  }
  // A transferred block invalidates every view on its buffer. Check the
  // whole batch before consuming the first one, including ordinary region
  // inputs (which may freely share with one another, but must stay usable).
  private checkLayoutPixels(entries:readonly {pixels:SnapshotPixels|RasterBlockTransfer}[]){
    const {width,height}=this.rootValue,T=CANONICAL_TILE_SIZE;
    const count=Math.ceil(width/T)*Math.ceil(height/T);
    const transfer=new Set<ArrayBufferLike>(),borrowed=new Set<ArrayBufferLike>();
    for(const {pixels} of entries){
      if('blocks' in pixels){
        if(pixels.width!==width||pixels.height!==height||!Array.isArray(pixels.blocks)||pixels.blocks.length!==count)
          throw Error('変形した区画の数が作品と一致しません。');
        for(const block of pixels.blocks){
          if(block===null)continue;
          if(!(block instanceof Uint8Array)||!(block.buffer instanceof ArrayBuffer)||block.byteLength!==T*T*4||
            block.byteOffset||block.buffer.byteLength!==block.byteLength)throw Error('変形した区画の大きさが正しくありません。');
          if(transfer.has(block.buffer)||borrowed.has(block.buffer))throw Error('duplicate transfer buffer');
          transfer.add(block.buffer);
        }
      }else{
        const data='pixels' in pixels?pixels.pixels:pixels;
        if(!(data instanceof Uint8Array||data instanceof Uint8ClampedArray)||
          ('pixels' in pixels?!validRegion(pixels,this.rootValue):pixels.length!==width*height*4))
          throw Error('変形結果の画素データが作品と一致しません。');
        if(transfer.has(data.buffer))throw Error('duplicate transfer buffer');
        borrowed.add(data.buffer);
      }
    }
  }
  placeRasterLayers(entries:readonly {id:LayerId;pixels:SnapshotPixels|RasterBlockTransfer;editable:EditableArtwork|null;mask:LayerMask|null}[]){
    this.open();
    if(this.slotsValue.length||!entries.length)throw Error('整列するレイヤーを指定してください。');
    const seen=new Set<LayerId>();
    const candidates=entries.map(({id,pixels,editable,mask})=>{
      if(seen.has(id))throw Error('同じレイヤーが重複しています。');
      seen.add(id);
      const layer=this.editableRaster(id);
      if(layer.baseColor==='white'||layer.deformation||layer.lineRegions||layer.imageLink||this.rootValue.isLayerPositionLocked(id)||
        layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')throw Error('このレイヤーは整列で移動できません。');
      return {id,layer,pixels,editable:validateEditableArtwork(editable),vectorMask:validateLayerMask(mask)};
    });
    this.checkLayoutPixels(candidates);
    try{
      for(const {id,layer,pixels,editable,vectorMask} of candidates){
        this.updatesValue.set(id,Object.freeze({...layer,surface:new RasterSurfaceManifest(layer.surface.descriptor)}));
        this.seedRasterPixels(id,pixels,true);
        this.meta(id,{editable,vectorMask});
      }
    }catch(error){this.failed=true;throw error;}
  }
  replaceLayerRaster(id:LayerId,pixels:Uint8Array|Uint8ClampedArray|RasterBlockTransfer,source?:RevisionId,editable?:EditableArtwork|null,deformation?:LayerDeformation|null,recipe?:Readonly<Record<string,unknown>>){
    this.open();
    if(this.slotsValue.length)throw new Error('Replace layer pixels as a standalone operation');
    if(source&&!this.doc.hasRevision(source))throw new Error('復元元の履歴が見つかりません。');
    const layer=this.editableRaster(id);
    if(layer.baseColor==='white')throw new Error('白背景を描画用に変換してから復元してください。');
    if(layer.imageLink)throw Error('画像の参照を解除してから画素を編集してください。');
    if(layer.deformation&&deformation===undefined)throw new Error('このレイヤーは変形を保持しています。画像に焼き込むか、変形の上に別レイヤーを追加してください。');
    if(deformation&&(!this.doc.hasRevision(deformation.sourceRevision)||
      !this.doc.revision(deformation.sourceRevision).root.hasLayer(deformation.sourceLayerId??id)))throw new Error('変形前の原本が見つかりません。');
    if(layer.editable&&editable===undefined)throw new Error('編集できるレイヤーです。専用の操作画面で編集するか、描画用に変換してください。');
    this.updatesValue.set(id,Object.freeze({...layer,surface:new RasterSurfaceManifest(layer.surface.descriptor)}));
    try{
      this.seedRasterPixels(id,pixels,true,deformation?.sourceRevision??source,recipe);
      if(deformation!==undefined)this.meta(id,{deformation:validateLayerDeformation(deformation)});
      if(editable!==undefined)this.setEditableArtwork(id,editable);
    }catch(error){
      // A rejected transfer must not leave a blank replacement that a
      // later metadata edit could accidentally publish.
      this.failed=true;throw error;
    }
    return true;
  }
  /** Source edits and all linked boolean results become one history entry.
   * Validate the complete batch before staging any pixels or metadata. */
  replaceEditableArtworkBatch(entries:readonly Readonly<{
    id:LayerId;pixels:Uint8Array|Uint8ClampedArray;content:EditableArtwork|null
  }>[]) {
    this.open();
    if(this.slotsValue.length||!entries.length)throw Error('編集するレイヤーを指定してください。');
    const seen=new Set<LayerId>(),expected=this.rootValue.width*this.rootValue.height*4;
    const candidates=entries.map(entry=>{
      if(seen.has(entry.id))throw Error('同じレイヤーが重複しています。');
      seen.add(entry.id);
      const layer=this.editableRaster(entry.id);
      if(layer.baseColor==='white'||layer.imageLink||layer.deformation||layer.lineRegions||
        !layer.editable||entry.pixels.length!==expected||
        layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')
        throw Error('図形を更新できないレイヤーが含まれています。');
      return {...entry,layer,content:validateEditableArtwork(entry.content)};
    });
    for(const {id,layer,pixels,content} of candidates){
      this.updatesValue.set(id,Object.freeze({...layer,surface:new RasterSurfaceManifest(layer.surface.descriptor)}));
      this.seedRasterPixels(id,pixels,true);
      this.meta(id,{editable:content});
    }
    return true;
  }
  /** Replaces a raster layer using only populated 128px renderer tiles.
   * A snapshot (not a strict delta) is essential: it supersedes old semantic
   * brush strokes during history replay, exactly like replaceLayerRaster(). */
  replaceLayerRasterTiles(
    id:LayerId,tiles:readonly Readonly<{key:string;pixels:Uint8Array}>[],
    source?:RevisionId,editable?:EditableArtwork|null,deformation?:LayerDeformation|null
  ){
    this.open();
    if(this.slotsValue.length)throw new Error('Replace layer pixels as a standalone operation');
    if(source&&!this.doc.hasRevision(source))throw new Error('復元元の履歴が見つかりません。');
    const layer=this.editableRaster(id),tileSize=128,canonical=CANONICAL_TILE_SIZE;
    if(layer.baseColor==='white')throw new Error('白背景を描画用に変換してから復元してください。');
    if(layer.imageLink)throw Error('画像の参照を解除してから画素を編集してください。');
    if(layer.deformation&&deformation===undefined)throw new Error('このレイヤーは変形を保持しています。画像に焼き込むか、変形の上に別レイヤーを追加してください。');
    if(deformation&&(!this.doc.hasRevision(deformation.sourceRevision)||
      !this.doc.revision(deformation.sourceRevision).root.hasLayer(deformation.sourceLayerId??id)))throw new Error('変形前の原本が見つかりません。');
    if(layer.editable&&editable===undefined)throw new Error('編集できるレイヤーです。専用の操作画面で編集するか、描画用に変換してください。');
    if(canonical%tileSize!==0||layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')
      throw new Error('対応していない画像の区画形式です。');
    const seen=new Set<string>(),maxX=Math.ceil(this.rootValue.width/tileSize),maxY=Math.ceil(this.rootValue.height/tileSize);
    for(const tile of tiles){
      if(!/^\d+,\d+$/.test(tile.key)||seen.has(tile.key)||!(tile.pixels instanceof Uint8Array)||tile.pixels.length!==tileSize*tileSize*4)
        throw new Error('画像の区画が重複または破損しています。');
      const [x=NaN,y=NaN]=tile.key.split(',').map(Number);
      if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<0||x>=maxX||y>=maxY)
        throw new Error('画像の区画が作品の外です。');
      seen.add(tile.key);
    }
    const empty=new RasterSurfaceManifest(layer.surface.descriptor);
    const working=new RasterWorkingSet(empty,this.doc._internal(CORE_INTERNAL).store);
    for(const {key,pixels} of tiles){
      if(!pixels.some(value=>value!==0))continue;
      const [tx=NaN,ty=NaN]=key.split(',').map(Number),originX=tx*tileSize,originY=ty*tileSize;
      const cx=Math.floor(originX/canonical),cy=Math.floor(originY/canonical);
      const localX=originX-cx*canonical,localY=originY-cy*canonical;
      const w=Math.min(tileSize,this.rootValue.width-originX),h=Math.min(tileSize,this.rootValue.height-originY);
      working.editTile(cx,cy,bytes=>{
        for(let row=0;row<h;row++)bytes.set(
          pixels.subarray(row*tileSize*4,row*tileSize*4+w*4),
          ((localY+row)*canonical+localX)*4
        );
      });
    }
    this.updatesValue.set(id,Object.freeze({...layer,surface:empty}));
    this.workingValue.set(id,working);
    const sourceRevision=deformation?.sourceRevision??source;
    this.slotsValue.push(Object.freeze({
      type:'working' as const,layerId:id,initial:true as const,replace:true as const,
      ...(sourceRevision?{source:sourceRevision}:{})
    }));
    if(deformation!==undefined)this.meta(id,{deformation:validateLayerDeformation(deformation)});
    if(editable!==undefined)this.setEditableArtwork(id,editable);
    return true;
  }
  /** Materialize complete changed 256px blocks, retaining semantic strokes
   * on every other block. Every in-canvas 128px child must be supplied,
   * including transparent children, so an omitted neighbor cannot be lost.
   * With shareSolids the receipt lists unique new payloads. The footprint
   * and the resulting layer still contain every addressed coordinate. */
  patchLayerRasterTiles(id:LayerId,blockKeys:readonly string[],tiles:readonly Readonly<{key:string;pixels:Uint8Array}>[],
    options?:{shareSolids?:boolean}){
    this.open();
    if(this.slotsValue.length||!blockKeys.length)throw Error('変更する画像の区画を指定してください。');
    const layer=this.editableRaster(id),size=128,T=CANONICAL_TILE_SIZE;
    if(layer.baseColor==='white'||layer.editable||layer.deformation||layer.imageLink||layer.lineRegions||
      T!==size*2||layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')
      throw Error('このレイヤーは区画ごとの描画に対応していません。');
    const validKey=(key:string,columns:number,rows:number)=>{
      if(!/^(0|[1-9]\d*),(0|[1-9]\d*)$/.test(key))throw Error('画像の区画が正しくありません。');
      const [x=NaN,y=NaN]=key.split(',').map(Number);
      if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x>=columns||y>=rows)throw Error('画像の区画が作品の外です。');
      return [x,y] as const;
    };
    const width=this.rootValue.width,height=this.rootValue.height,blocks=new Set<string>(),expected=new Set<string>();
    for(const key of blockKeys){
      const [x,y]=validKey(key,Math.ceil(width/T),Math.ceil(height/T));
      if(blocks.has(key))throw Error('画像の区画が重複しています。');
      blocks.add(key);
      for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++)
        if((x*2+dx)*size<width&&(y*2+dy)*size<height)expected.add(`${x*2+dx},${y*2+dy}`);
    }
    const seen=new Set<string>(),shared=new Map<string,Uint8Array|null>();
    // At page edges, a uniformly coloured visible part has transparent
    // padding. Verify the bytes once per child image and visible extent.
    // Never trust a producer's colour hint, including under zero alpha.
    const edges=new Map<string,Padded|null>();
    const checked=new Map<Uint8Array,{w:number;h:number;color:number|null}>();
    const flatChild=(pixels:Uint8Array,w:number,h:number)=>{
      const known=checked.get(pixels);
      if(known&&known.w===w&&known.h===h)return known.color;
      if(pixels.byteOffset%4)return null;
      const words=new Uint32Array(pixels.buffer,pixels.byteOffset,size*size);
      let color:number|null=words[0]!;
      rows:for(let j=0;j<size;j++){
        const start=j*size,end=start+(j<h?w:0);
        for(let i=start;i<end;i++)if(words[i]!==color){color=null;break rows;}
        for(let i=end;i<start+size;i++)if(words[i]){color=null;break rows;}
      }
      checked.set(pixels,{w,h,color});
      return color;
    };
    for(const tile of tiles){
      const [u,v]=validKey(tile.key,Math.ceil(width/size),Math.ceil(height/size));
      if(!expected.has(tile.key)||seen.has(tile.key)||!(tile.pixels instanceof Uint8Array)||tile.pixels.length!==size*size*4)
        throw Error('変更区画の画素が不足または重複しています。');
      seen.add(tile.key);
      const x=Math.floor(u/2),y=Math.floor(v/2),parent=x+','+y;
      if((x+1)*T<=width&&(y+1)*T<=height){
        const first=shared.get(parent);
        shared.set(parent,first===undefined||first===tile.pixels?tile.pixels:null);
      }else{
        const previous=edges.get(parent);
        if(previous===null)continue;
        const rgba=flatChild(tile.pixels,Math.min(size,width-u*size),Math.min(size,height-v*size));
        if(rgba===null||previous&&previous.rgba!==rgba)edges.set(parent,null);
        else if(!previous)edges.set(parent,{rgba,width:Math.min(T,width-x*T),height:Math.min(T,height-y*T)});
      }
    }
    if(seen.size!==expected.size)throw Error('隣り合う区画の画素が不足しています。');
    // Shared children are an opportunity, never proof of a flat colour.
    // Mixed children keep the full path. No caller-owned buffer survives.
    const working=new RasterWorkingSet(layer.surface,this.doc._internal(CORE_INTERNAL).store,options?.shareSolids);
    const colors=new Map<Uint8Array,number|null>();
    for(const key of blocks){
      const edge=edges.get(key);
      if(edge){working.changed.set(key,edge.rgba?Object.freeze(edge):0);continue;}
      const common=shared.get(key);
      if(common&&common.byteOffset%4===0){
        let color=colors.get(common);
        if(color===undefined){
          const words=new Uint32Array(common.buffer,common.byteOffset,size*size);
          color=words[0]!;
          for(let i=1;i<words.length;i++)if(words[i]!==color){color=null;break;}
          colors.set(common,color);
        }
        if(color!==null){working.changed.set(key,color);continue;}
      }
      working.changed.set(key,new Uint8Array(T*T*4));
    }
    for(const {key,pixels} of tiles){
      const [x,y]=key.split(',').map(Number),cx=Math.floor(x!/2),cy=Math.floor(y!/2);
      if(!(working.changed.get(cx+','+cy) instanceof Uint8Array))continue;
      const localX=x!%2*size,localY=y!%2*size,w=Math.min(size,width-x!*size),h=Math.min(size,height-y!*size);
      working.editTile(cx,cy,bytes=>{
        for(let row=0;row<h;row++)bytes.set(pixels.subarray(row*size*4,row*size*4+w*4),((localY+row)*T+localX)*4);
      });
    }
    this.workingValue.set(id,working);
    this.slotsValue.push(Object.freeze({type:'working',layerId:id,initial:true,partial:true}));
    return true;
  }
  /** One atomic non-destructive snapshot per layer, all in the SAME
   * revision. Ordinary replaceLayerDeformation deliberately stays
   * standalone; this explicit API validates every target before writing. */
  replaceLayerDeformationsBatch(entries:readonly Readonly<{
    id:LayerId;pixels:SnapshotPixels|RasterBlockTransfer;deformation?:LayerDeformation;content?:EditableArtwork
  }>[]) {
    this.open();
    if(this.slotsValue.length||entries.length<2)throw Error('複数レイヤーをまとめて変形するには2枚以上指定してください。');
    const seen=new Set<LayerId>();
    const candidates=entries.map(entry=>{
      if(seen.has(entry.id))throw Error('同じレイヤーが重複しています。');
      seen.add(entry.id);
      const layer=this.editableRaster(entry.id);
      if(layer.baseColor==='white'||layer.imageLink||layer.lineRegions||
        this.rootValue.isLayerPositionLocked(entry.id))
        throw Error('まとめて変形できないレイヤーが含まれています。');
      if(layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')
        throw Error('変形結果の画素データが作品と一致しません。');
      if(entry.content){
        if(!layer.editable||layer.deformation||entry.deformation)throw Error('編集情報を保って変形できません。');
        const content=validateEditableArtwork(entry.content);
        if(!content||content.kind==='gradient'||content.kind!==layer.editable.kind)throw Error('編集できるレイヤーの種類を変更できません。');
        return {id:entry.id,layer,pixels:entry.pixels,content,deformation:null};
      }
      if(layer.editable)throw Error('図形や文字の元の編集情報が必要です。');
      const deformation=validateLayerDeformation(entry.deformation);
      if(!deformation||!this.doc.hasRevision(deformation.sourceRevision)||
        !this.doc.revision(deformation.sourceRevision).root.hasLayer(deformation.sourceLayerId??entry.id))
        throw Error('変形前の画像の履歴が見つかりません。');
      const saved=layer.deformation;
      if(saved&&(saved.enabled===false||deformation.enabled===false||saved.mode!=='affine'||deformation.mode!=='affine'||saved.selection||deformation.selection||
        saved.postPaint?.length||deformation.postPaint?.length||
        saved.sourceRevision!==deformation.sourceRevision||
        (saved.sourceLayerId??entry.id)!==(deformation.sourceLayerId??entry.id)))
        throw Error('元画像を保った移動・回転・拡縮だけをまとめて再編集できます。');
      return {id:entry.id,layer,pixels:entry.pixels,deformation,content:null};
    });
    this.checkLayoutPixels(candidates);
    try{
      for(const {id,layer,pixels,deformation,content} of candidates){
        this.updatesValue.set(id,Object.freeze({...layer,surface:new RasterSurfaceManifest(layer.surface.descriptor)}));
        this.seedRasterPixels(id,pixels,true,deformation?.sourceRevision);
        if(content)this.meta(id,{editable:content});else this.meta(id,{deformation});
      }
    }catch(error){this.failed=true;throw error;}
    return true;
  }
  replaceLayerDeformation(id:LayerId,pixels:Uint8Array|Uint8ClampedArray|RasterBlockTransfer,deformation:LayerDeformation|null){
    const layer=this.rootValue.getLayer(id);
    this.replaceLayerRaster(id,pixels,undefined,undefined,deformation);
    if(!layer.deformation||!layer.surface.hasMutations())return;
    const byOperation=new Map<string,DirtyTileHint[]>();
    for(const [tile,value] of layer.surface.tiles.entries()){
      const [tileX,tileY]=parseTileKey(tile);
      for(const mutation of value.mutations){
        const key=operationKeyText(mutation.operationKey);
        const hints=byOperation.get(key)??[];
        hints.push({tileX,tileY,bounds:mutation.bounds,workUnits:mutation.workUnits,commandIndices:mutation.commandIndices});
        byOperation.set(key,hints);
      }
    }
    for(const operation of this.doc.rasterReplayPlan().operations){
      if(operation.kind!=='brush.stroke'||operation.targetEntityIds[0]!==id)continue;
      const hints=byOperation.get(operationKeyText(operation.key));
      if(!hints?.length)continue;
      this.recordRasterOperation(id,operation,hints);
    }
  }
  replaceDeformationOriginal(id:LayerId,pixels:Uint8Array,mask:LayerMask|null){
    const layer=this.updatesValue.get(id),deformation=layer?.deformation;
    if(!deformation)throw Error('元の絵を入れ替える変形が見つかりません。');
    const groups=this.rootValue.groupsForLayer(id),outer=groups[0];
    const reference=outer?this.rootValue.rootLayerIds.findLast(item=>outer.members.includes(item))??id:id;
    const sourceId=this.addRasterSnapshotAbove(reference,pixels,layer.name.slice(0,4060)+'（変形原本）',false,false);
    this.meta(sourceId,{visible:false,locked:true,positionLocked:true,vectorMask:validateLayerMask(mask)});
    const revision=this.resultId??=this.doc._internal(CORE_INTERNAL).ids.revision();
    this.meta(id,{deformation:validateLayerDeformation({...deformation,sourceRevision:revision,sourceLayerId:sourceId})});
  }
  setLayerImageLink(id:LayerId,input:LayerImageLink|null){
    const layer=this.updatesValue.get(id)??this.rootValue.getLayer(id);
    const link=validateLayerImageLink(input);
    if(link&&(layer.baseColor||layer.editable||layer.deformation||layer.lineRegions))
      throw Error('配置した画像のレイヤーを選んでください。');
    if(link?.kind==='instance'){
      const source=this.updatesValue.get(link.sourceId)??this.rootValue.layers.get(link.sourceId);
      const dependents=this.rootValue.rootLayerIds.some(candidate=>{
        const link=(this.updatesValue.get(candidate)??this.rootValue.getLayer(candidate)).imageLink;
        return link?.kind==='instance'&&link.sourceId===id;
      });
      if(!source||source.id===id||!source.imageLink||source.imageLink.kind==='instance'||dependents)
        throw Error('同じ画像を参照する複製には、リンクまたは埋め込みの元レイヤーを指定してください。');
    }
    return this.meta(id,{imageLink:link});
  }
  updateLayerImagePixels(id:LayerId,pixels:Uint8Array,input:LayerImageLink){
    this.open();
    const layer=this.editableRaster(id);
    if(!layer.imageLink||layer.deformation||this.workingValue.has(id))throw Error('更新する画像を選んでください。');
    this.updatesValue.set(id,Object.freeze({...layer,surface:new RasterSurfaceManifest(layer.surface.descriptor)}));
    this.seedRasterPixels(id,pixels,true);
    this.setLayerImageLink(id,input);
  }
  setFillInk(id:LayerId,fillInk:NonNullable<LayerNode['fillInk']>|null){
    return this.meta(id,{fillInk});
  }
  setLineRegions(id:LayerId,data:LineRegions){
    const region=validateLineRegions(data)!;
    if(!this.doc.hasRevision(region.sourceRevision))throw Error('元の線画が見つかりません。');
    const root=this.doc.revision(region.sourceRevision).root;
    if(region.sources.some(source=>!root.hasLayer(source)))throw Error('参照元の線画が見つかりません。');
    return this.meta(id,{lineRegions:region});
  }
  bakeLayerDeformation(id:LayerId){
    const layer=this.editableRaster(id);
    if(!layer.deformation)throw new Error('再編集できる変形がありません。');
    return this.meta(id,{deformation:null});
  }
  /** Seed a translated layer from only occupied 128px tiles. This preserves
   * its source-space pixel positions even with non-aligned document offsets. */
  private seedRasterTiles(id:LayerId,source:RasterPixelTiles){
    const chunk=source.tileSize,canonical=CANONICAL_TILE_SIZE;
    for(const {key,pixels} of source.tiles){
      if(!pixels.some(v=>v!==0))continue;
      const [sx=NaN,sy=NaN]=key.split(',').map(Number);
      const sourceX=sx*chunk,sourceY=sy*chunk;
      const left=source.x+sourceX,top=source.y+sourceY;
      const width=Math.min(chunk,source.width-sourceX),height=Math.min(chunk,source.height-sourceY);
      const right=left+width,bottom=top+height;
      for(let tileY=Math.floor(top/canonical);tileY<Math.ceil(bottom/canonical);tileY++)
        for(let tileX=Math.floor(left/canonical);tileX<Math.ceil(right/canonical);tileX++){
          const x0=Math.max(left,tileX*canonical),x1=Math.min(right,(tileX+1)*canonical);
          const y0=Math.max(top,tileY*canonical),y1=Math.min(bottom,(tileY+1)*canonical);
          this.editTile(id,tileX,tileY,destination=>{
            for(let y=y0;y<y1;y++){
              const from=((y-top)*chunk+x0-left)*4;
              const to=((y-tileY*canonical)*canonical+x0-tileX*canonical)*4;
              destination.set(pixels.subarray(from,from+(x1-x0)*4),to);
            }
          });
        }
    }
  }
  setAffineRun(run:import('./history').AffineRun){
    this.open();
    const slot=this.slotsValue[0];
    if(slot?.type!=='working'||!slot.replace||this.updatesValue.get(slot.layerId)?.deformation?.mode!=='affine')
      throw Error('変形の履歴を記録できません。');
    this.slotsValue[0]=Object.freeze({...slot,affineRun:run});
  }
  private takeRasterBlocks(id:LayerId,input:RasterBlockTransfer,working:RasterWorkingSet){
    const {width,height}=this.rootValue,T=CANONICAL_TILE_SIZE;
    const columns=Math.ceil(width/T),count=columns*Math.ceil(height/T);
    if(input.width!==width||input.height!==height||!Array.isArray(input.blocks)||input.blocks.length!==count)
      throw Error('変形した区画の数が作品と一致しません。');
    const buffers:Uint8Array[]=[],positions:number[]=[];
    for(let i=0;i<count;i++){
      const block=input.blocks[i];
      if(block===null)continue;
      if(!(block instanceof Uint8Array)||!(block.buffer instanceof ArrayBuffer)||block.byteLength!==T*T*4)
        throw Error('変形した区画の大きさが正しくありません。');
      buffers.push(block);positions.push(i);
    }
    // Detach before exposing the staged transaction to its caller. The
    // regular commit transfer still protects later editTile callbacks.
    const owned=defaultOwnershipTransfer.transferBatch(buffers);
    const prior=this.rootValue.getLayer(id).surface;
    for(let j=0;j<owned.length;j++){
      const i=positions[j]!,x=i%columns,y=Math.floor(i/columns);
      const key=tileKey(x,y),old=prior.tiles.get(key)?.baseBlockId;
      const bytes=owned[j]!,words=new Uint32Array(bytes.buffer);
      const w=Math.min(width-x*T,T),h=Math.min(height-y*T,T);
      // Clear padding even for untrusted producers. A future canvas
      // expansion must never reveal pixels beyond the old canvas.
      if(w<T)for(let row=0;row<h;row++)words.fill(0,row*T+w,(row+1)*T);
      if(h<T)words.fill(0,h*T);
      const kind=working.store.classifyRGBA(old??undefined,words,0,T,w,h);
      if(kind!=='empty')working.changed.set(key,kind==='shared'&&old?old:bytes);
    }
  }
  private seedRasterPixels(id:LayerId,pixels:SnapshotPixels|RasterBlockTransfer,replace=false,source?:RevisionId,recipe?:Readonly<Record<string,unknown>>){
    const layer=this.updatesValue.get(id)!;
    if(layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')throw new Error('対応していない画素形式です。');
    const working=new RasterWorkingSet(layer.surface,this.doc._internal(CORE_INTERNAL).store);
    if('blocks' in pixels){
      if(!replace)throw Error('変形結果の書き込み先が見つかりません。');
      this.takeRasterBlocks(id,pixels,working);
    }else this.seedSnapshot(id,pixels,replace,working);
    if(working.changedTileCount||replace){
      this.workingValue.set(id,working);
      this.slotsValue.push(Object.freeze({type:'working',layerId:id,initial:true,...(replace?{replace:true as const}:{}),...(source?{source}:{}),...(recipe?{recipe}:{})}));
    }
  }
  private seedSnapshot(id:LayerId,pixels:SnapshotPixels,replace:boolean,working:RasterWorkingSet){
    const {width:documentWidth,height:documentHeight}=this.rootValue;
    // Both a compact transformed image and a full snapshot replace the
    // complete surface. The area outside the source is transparent.
    if('pixels' in pixels){
      if(!validRegion(pixels,this.rootValue))throw Error('変形画像の範囲が正しくありません。');
    }else if(pixels.length!==documentWidth*documentHeight*4)throw new Error('画像の大きさが作品と一致しません。');
    const {x,y,width:stride,height,pixels:data}='pixels' in pixels?pixels:
      {x:0,y:0,width:documentWidth,height:documentHeight,pixels};
    const size=CANONICAL_TILE_SIZE,right=x+stride,bottom=y+height;
    const bytes=new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
    const words=data.byteOffset%4===0?new Uint32Array(data.buffer,data.byteOffset,data.length/4):null;
    const prior=replace&&this.rootValue.hasLayer(id)?this.rootValue.getLayer(id).surface:null;
    for(let ty=Math.floor(y/size);ty*size<bottom;ty++){
      const top=Math.max(ty*size,y),dy=top-ty*size,h=Math.min((ty+1)*size,bottom)-top;
      for(let tx=Math.floor(x/size);tx*size<right;tx++){
        const left=Math.max(tx*size,x),dx=left-tx*size,w=Math.min((tx+1)*size,right)-left;
        const start=(top-y)*stride+left-x,key=tileKey(tx,ty);
        if(words){
          // An origin-aligned rectangle implicitly supplies all-zero right
          // and bottom padding. Reuse only after checking that padding too.
          const aligned=dx===0&&dy===0;
          const old=aligned?prior?.tiles.get(key)?.baseBlockId:undefined;
          const kind=working.store.classifyRGBA(old??undefined,words,start,stride,w,h);
          if(kind==='empty')continue;
          if(kind==='shared'&&old){working.changed.set(key,old);continue;}
          const rgba=words[start]!;
          if(aligned&&rgba&&uniformRectangle(words,start,stride,w,h,rgba)){
            working.changed.set(key,w===size&&h===size?rgba:Object.freeze({rgba,width:w,height:h}));
            continue;
          }
        }
        const tile=new Uint8Array(size*size*4);
        for(let row=0,from=start*4,to=(dy*size+dx)*4;row<h;row++,from+=stride*4,to+=size*4)
          tile.set(bytes.subarray(from,from+w*4),to);
        if(words||tile.some(value=>value!==0))working.changed.set(key,tile);
      }
    }
  }
  deleteRasterLayers(ids:ReadonlySet<LayerId>){
    this.open();
    if(this.slotsValue.length)throw new Error('Layer deletion must start its own transaction');
    return this.removeRasterLayers(ids);
  }
  bakeVectorLayerMask(id:LayerId,pixels:Uint8Array){
    this.open();
    if(this.slotsValue.length)throw new Error('Apply the mask as its own transaction');
    const layer=this.rootValue.getLayer(id);
    if(!layer.vectorMask?.enabled||this.rootValue.isLayerContentLocked(id))throw new Error('有効なマスクが付いた、ロックされていないレイヤーを選んでください。');
    this.replaceLayerRaster(id,pixels);
    this.meta(id,{vectorMask:null});
    return id;
  }
  replaceRasterLayers(ids:ReadonlySet<LayerId>,referenceId:LayerId,pixels:Uint8ClampedArray,name:string){
    if(!ids.size||!ids.has(referenceId)||this.slotsValue.length)throw new Error('結合するレイヤーを選んでください。');
    const id=this.addRasterSnapshotAbove(referenceId,pixels,name);
    this.removeRasterLayers(ids);
    return id;
  }
  private removeRasterLayers(ids:ReadonlySet<LayerId>){
    if(!ids.size)return false;
    const root=this.rootValue;
    for(const id of ids){
      if(root.isLayerLocked(id))throw new Error('ロックを解除してから削除してください。');
    }
    const order=(this.rootOrderValue??root.rootLayerIds).filter(id=>!ids.has(id));
    if(!order.some(id=>(this.updatesValue.get(id)??root.getLayer(id)).baseColor!=='white'))throw new Error('描画用レイヤーは一枚以上残してください。');
    const originalGroups=this.groupsValue??root.layerGroups;
    const groups=originalGroups.map(group=>({...group,members:group.members.filter(id=>!ids.has(id))})).filter(group=>group.members.length);
    this.rootOrderValue=order;
    this.deletedValue=new Set(ids);
    if(originalGroups.length)this.groupsValue=validateLayerGroups(groups,order);
    this.slotsValue.push(Object.freeze({type:'delete',ids:Object.freeze([...ids])}));
    return true;
  }
  pinRevision(name:string,note:string){
    this.open();
    if(this.slotsValue.length)throw new Error('Save snapshot as a standalone operation');
    name=name.trim();
    note=note.trim();
    if(!name||name.length>160||note.length>2000)throw new Error('名前は160文字以内、メモは2000文字以内で入力してください。');
    this.slotsValue.push(Object.freeze({type:'pin-revision',name,note}));
    return true;
  }
  restoreRevision(revisionId:RevisionId,flags:readonly HistoryLayerFlags[]=[]){
    this.open();
    if(this.slotsValue.length)throw new Error('History restore must be its own transaction');
    const root=this.doc.revision(revisionId).root,seen=new Set<LayerId>();
    const changes=flags.filter(({id,alphaLocked,clipSourceId})=>{
      if(seen.has(id)||!root.hasLayer(id)||typeof alphaLocked!=='boolean')throw Error('履歴のレイヤー設定が正しくありません。');
      const layer=root.getLayer(id);seen.add(id);
      if(clipSourceId&&clipSourceId!==layer.clipSourceId&&(!root.hasLayer(clipSourceId)||layer.baseColor||
        root.rootLayerIds.indexOf(clipSourceId)>=root.rootLayerIds.indexOf(id)||
        root.groupsForLayer(id).at(-1)?.id!==root.groupsForLayer(clipSourceId).at(-1)?.id))
        throw Error('履歴のクリップ元が正しくありません。');
      return alphaLocked!==!!layer.alphaLocked||clipSourceId!==(layer.clipSourceId??null);
    }).map(flag=>Object.freeze({...flag}));
    if(revisionId===this.baseValue&&!changes.length)return false;
    this.slotsValue.push(Object.freeze({type:'restore-revision',revisionId,flags:Object.freeze(changes)}));
    return true;
  }
  saveLayerComp(name:string,saveVisibility:boolean,saveOpacity:boolean,existingId?:LayerId,saveBlend=false){
    this.open();
    const title=name.trim(),root=this.rootValue,existing=root.layerComps;
    if(!title||title.length>4096||(!saveVisibility&&!saveOpacity&&!saveBlend))throw new Error('名前と保存する項目を指定してください。');
    if(existingId&&!existing.some(comp=>comp.id===existingId))throw new Error('表示案が見つかりません。');
    const id=existingId??this.doc._internal(CORE_INTERNAL).ids.layer();
    const layers=root.rootLayerIds.map(layerId=>{
      const layer=root.getLayer(layerId);
      return Object.freeze({id:layerId,...(saveVisibility?{visible:layer.visible}:{}),...(saveOpacity?{opacity:layer.opacity}:{}),...(saveBlend?{blend:layer.blend??null}:{})});
    });
    const groups=saveVisibility?root.layerGroups.map(group=>Object.freeze({id:group.id,visible:group.visible})):[];
    const comp=Object.freeze({id,name:title,saveVisibility,saveOpacity,...(saveBlend?{saveBlend:true}:{}),layers:Object.freeze(layers),groups:Object.freeze(groups)});
    return this.editComps(id,existingId?'update':'create',existingId?existing.map(old=>old.id===id?comp:old):[...existing,comp]);
  }
  deleteLayerComp(id:LayerId){
    this.open();
    const comps=this.rootValue.layerComps;
    if(!comps.some(comp=>comp.id===id))return false;
    return this.editComps(id,'delete',comps.filter(comp=>comp.id!==id));
  }
  applyLayerComp(id:LayerId){
    this.open();
    const root=this.rootValue,comp=root.layerComps.find(item=>item.id===id);
    if(!comp)throw new Error('表示案が見つかりません。');
    let changed=false;
    for(const state of comp.layers){
      if(!root.hasLayer(state.id))continue;
      if(state.visible!==undefined)changed=this.setLayerVisibility(state.id,state.visible)||changed;
      if(state.opacity!==undefined)changed=this.setLayerOpacity(state.id,state.opacity)||changed;
      if(state.blend!==undefined)changed=this.setLayerBlend(state.id,state.blend)||changed;
    }
    const groupStates=new Map(comp.groups.map(group=>[group.id,group.visible]));
    const groups=root.layerGroups.map(group=>{
      const visible=groupStates.get(group.id);
      return visible===undefined||visible===group.visible?group:{...group,visible};
    });
    if(groups.some((group,index)=>group!==root.layerGroups[index]))return this.editGroups('apply-comp',id,groups);
    return changed;
  }
  private editComps(id:LayerId,action:string,comps:readonly LayerComp[]){
    this.compsValue=Object.freeze(comps);
    this.slotsValue.push(Object.freeze({type:'comps',id,action}));
    return true;
  }
  createLayerGroup(ids:ReadonlySet<LayerId>,name:string,packSeparated=false){
    this.open();
    if(this.slotsValue.length)throw new Error('グループ化は独立した操作として実行してください。');
    const original=this.rootValue.rootLayerIds;
    const members=original.filter(id=>ids.has(id));
    if(members.length!==ids.size||!members.length)throw new Error('まとめるレイヤーを選んでください。');
    if(members.some(id=>this.rootValue.getLayer(id).baseColor==='white'||this.rootValue.isLayerLocked(id)))
      throw new Error('白背景やロック中のレイヤーはグループ化できません。');
    const first=original.indexOf(members[0]!);
    const spread=original.indexOf(members.at(-1)!)-first+1!==members.length;
    // Keep the old order unless the user explicitly approved packing separate layers.
    if(spread&&!packSeparated)throw new Error('離れたレイヤーをまとめるには、重なり順の変更を確認してください。');
    const order=spread
      ?[...original.slice(0,first).filter(id=>!ids.has(id)),...members,
        ...original.slice(first).filter(id=>!ids.has(id))]
      :[...original];
    const id=this.doc._internal(CORE_INTERNAL).ids.layer();
    const groups=[...this.rootValue.layerGroups,{id,name:name.trim(),members,visible:true,locked:false}];
    try{
      // Check all old groups before mutating the transaction. A nested group must
      // not be torn apart merely to make a noncontiguous selection fit.
      validateLayerGroups(groups,order);
    }catch(error){
      if(error instanceof Error&&(error.message.includes('stay together')||error.message.includes('overlapping')))
        throw new Error('既存グループを途中で分ける配置にはできません。グループごと選ぶか、並び順を変えてください。');
      throw error;
    }
    if(spread)this.rootOrderValue=order;
    return this.editGroups('create',id,groups);
  }
  updateLayerGroup(id:LayerId,patch:Partial<Pick<LayerGroup,'name'|'visible'|'locked'|'compositing'>>){
    const groups=this.rootValue.layerGroups;
    if(!groups.some(group=>group.id===id))throw new Error('グループが見つかりません。');
    return this.editGroups('update',id,groups.map(group=>group.id===id?{...group,...patch}:group));
  }
  dissolveLayerGroup(id:LayerId){
    const groups=this.rootValue.layerGroups;
    if(!groups.some(group=>group.id===id))return false;
    return this.editGroups('dissolve',id,groups.filter(group=>group.id!==id));
  }
  moveLayersIntoGroup(ids:ReadonlySet<LayerId>,destination:LayerId|null){
    return this.moveGroupMembers(ids,destination,null);
  }
  moveGroupIntoGroup(id:LayerId,destination:LayerId|null){
    const group=this.rootValue.layerGroups.find(candidate=>candidate.id===id);
    if(!group)throw new Error('グループが見つかりません。');
    return this.moveGroupMembers(new Set(group.members),destination,group);
  }
  private moveGroupMembers(ids:ReadonlySet<LayerId>,destination:LayerId|null,sourceGroup:LayerGroup|null){
    this.open();
    if(this.slotsValue.length)throw new Error('Layer move must start its own transaction');
    const root=this.rootValue;
    const members=root.rootLayerIds.filter(id=>ids.has(id));
    if(!members.length||members.length!==ids.size)return false;
    const groups=root.layerGroups;
    const target=destination===null?null:groups.find(group=>group.id===destination);
    if(destination!==null&&!target)throw new Error('移動先のグループが見つかりません。');
    if(members.some(id=>root.getLayer(id).baseColor==='white'||root.isLayerPositionLocked(id)))throw new Error('白背景や位置をロックしたレイヤーは移動できません。');
    const targetRemaining=target?.members.filter(id=>!ids.has(id));
    if(target&&(!targetRemaining?.length||(sourceGroup&&target.members.every(id=>ids.has(id)))))throw new Error('移動するグループの内部は移動先にできません。');
    const targetPath=target?root.groupsForLayer(target.members[0]!):[];
    const targetAncestors=new Set(targetPath.slice(0,targetPath.findIndex(group=>group.id===target?.id)+1).map(group=>group.id));
    if(groups.some(group=>targetAncestors.has(group.id)&&group.locked))throw new Error('ロック中のグループには移動できません。');
    if(members.every(id=>root.groupsForLayer(id).at(-1)?.id===(target?.id))&&!sourceGroup)return false;
    const remaining=root.rootLayerIds.filter(id=>!ids.has(id));
    const insertion=targetRemaining?.length?remaining.indexOf(targetRemaining.reduce((top,id)=>remaining.indexOf(id)>remaining.indexOf(top)?id:top))+1:remaining.length;
    const order=[...remaining.slice(0,insertion),...members,...remaining.slice(insertion)];
    const updated:LayerGroup[]=[];
    const sourceIndex=sourceGroup?groups.indexOf(sourceGroup):-1;
    for(const [index,group] of groups.entries()){
      if(sourceIndex>=0&&index>=sourceIndex&&group.members.every(id=>ids.has(id))){
        updated.push(group);
        continue;
      }
      const retained=group.members.filter(id=>!ids.has(id));
      if(targetAncestors.has(group.id))retained.push(...members);
      if(retained.length)updated.push({...group,members:retained});
    }
    this.rootOrderValue=order;
    return this.editGroups('move',sourceGroup?.id??members[0]!,updated);
  }
  moveLayerGroup(id:LayerId,direction:-1|1){
    this.open();
    if(this.slotsValue.length)throw new Error('Layer move must start its own transaction');
    if(direction!==1&&direction!==-1)throw new Error('invalid layer move direction');
    const root=this.rootValue,group=root.layerGroups.find(candidate=>candidate.id===id);
    if(!group)return false;
    if(group.members.some(member=>root.isLayerPositionLocked(member)))throw new Error('位置をロックしたレイヤーを含むグループは移動できません。');
    const order=[...root.rootLayerIds],ids=new Set(group.members);
    const first=order.findIndex(member=>ids.has(member)),last=first+ids.size-1;
    const adjacent=order[direction===1?last+1:first-1];
    if(!adjacent||root.getLayer(adjacent).baseColor==='white')return false;
    const depth=root.groupsForLayer(order[first]!).findIndex(candidate=>candidate.id===id);
    const adjacentPath=root.groupsForLayer(adjacent);
    const sourcePath=root.groupsForLayer(order[first]!);
    if(depth<0||sourcePath.slice(0,depth).some((parent,index)=>adjacentPath[index]?.id!==parent.id))return false;
    const siblingLength=adjacentPath[depth]?.members.length??1;
    const moved=order.splice(first,ids.size);
    order.splice(first+direction*siblingLength,0,...moved);
    this.rootOrderValue=order;
    return this.editGroups('reorder',id,root.layerGroups);
  }
  private editGroups(action:string,id:LayerId,groups:readonly LayerGroup[]){
    this.open();
    this.groupsValue=validateLayerGroups(groups,this.rootOrderValue??this.rootValue.rootLayerIds);
    this.slotsValue.push(Object.freeze({type:'groups',action,id}));
    return true;
  }
  canReorderRasterLayers(first:LayerId,second:LayerId){
    return this.rootValue.groupsForLayer(first).map(group=>group.id).join(' ')===this.rootValue.groupsForLayer(second).map(group=>group.id).join(' ');
  }
  moveRasterLayer(id:LayerId,direction:-1|1){
    if(direction!==-1&&direction!==1)throw new Error('invalid layer move direction');
    const fromIndex=this.rootValue.rootLayerIds.indexOf(id);
    if(fromIndex<0)throw new Error('missing layer');
    return this.moveRasterLayerTo(id,fromIndex+direction);
  }
  moveRasterLayerTo(id:LayerId,toIndex:number){
    this.open();
    if(this.slotsValue.length)throw new Error('Layer move must start its own transaction');
    const order=[...this.rootValue.rootLayerIds],fromIndex=order.indexOf(id);
    if(fromIndex<0)throw new Error('missing layer');
    if(!Number.isInteger(toIndex)||toIndex<0||toIndex>=order.length||toIndex===fromIndex)return false;
    const affected=order.slice(Math.min(fromIndex,toIndex),Math.max(fromIndex,toIndex)+1);
    if(this.rootValue.isLayerPositionLocked(id)||affected.some(layerId=>this.rootValue.getLayer(layerId).baseColor==='white'||!this.canReorderRasterLayers(id,layerId)))return false;
    order.splice(fromIndex,1);
    order.splice(toIndex,0,id);
    this.rootOrderValue=order;
    this.slotsValue.push(Object.freeze({type:'reorder',layerId:id,fromIndex,toIndex}));
    return true;
  }
  moveRasterLayers(ids:ReadonlySet<LayerId>,direction:-1|1){
    this.open();
    if(this.slotsValue.length)throw new Error('Layer move must start its own transaction');
    if(direction!==-1&&direction!==1)throw new Error('invalid layer move direction');
    const order=[...this.rootValue.rootLayerIds];
    if(!ids.size)return false;
    for(const id of ids){
      const layer=this.rootValue.getLayer(id);
      if(this.rootValue.isLayerPositionLocked(id)||layer.baseColor==='white')throw new Error('ロック中のレイヤーまたは白背景はまとめて移動できません。');
    }
    const original=new Map(order.map((id,index)=>[id,index]));
    for(let index=direction===1?order.length-2:1;index>=0&&index<order.length;index-=direction){
      const id=order[index]!,adjacent=order[index+direction];
      if(!ids.has(id)||!adjacent||ids.has(adjacent)||this.rootValue.getLayer(adjacent).baseColor==='white'||!this.canReorderRasterLayers(id,adjacent))continue;
      order[index]=adjacent;
      order[index+direction]=id;
    }
    for(const [toIndex,id] of order.entries()){
      const fromIndex=original.get(id)!;
      if(ids.has(id)&&fromIndex!==toIndex)this.slotsValue.push(Object.freeze({type:'reorder',layerId:id,fromIndex,toIndex}));
    }
    if(!this.slotsValue.length)return false;
    this.rootOrderValue=order;
    return true;
  }
  editTile(layerId:LayerId,x:number,y:number,edit:(b:Uint8Array)=>void){this.open();tileKey(x,y);let w=this.workingValue.get(layerId);
    if(!w){const l=this.editableRaster(layerId);if(l.baseColor==='white')throw new Error('Materialize the white background before direct pixel editing');if(l.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')throw new Error('direct byte edit requires rgba.unorm8.v1');w=new RasterWorkingSet(l.surface,this.doc._internal(CORE_INTERNAL).store);this.workingValue.set(layerId,w);this.slotsValue.push(Object.freeze({type:'working' as const,layerId,...(!this.rootValue.hasLayer(layerId)?{initial:true as const}:{})}));}
    try{w.editTile(x,y,edit);}catch(e){this.failed=true;throw e;}}
  setPixel(layerId:LayerId,x:number,y:number,rgba:readonly [number,number,number,number]){this.open();if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y))throw new Error('invalid pixel coordinate');for(const v of rgba)if(!Number.isInteger(v)||v<0||v>255)throw new Error('invalid channel');
    const tx=pixelToTile(x),ty=pixelToTile(y),p=(ty.local*CANONICAL_TILE_SIZE+tx.local)*4;this.editTile(layerId,tx.tile,ty.tile,b=>{b[p]=rgba[0];b[p+1]=rgba[1];b[p+2]=rgba[2];b[p+3]=rgba[3];});}
  recordRasterOperation(layerId:LayerId,mutation:RasterSemanticMutation,dirtyTiles:readonly DirtyTileHint[]):OperationKey{this.open();const layer=this.editableRaster(layerId);if(layer.baseColor==='white')throw new Error('Materialize the white background before brush editing');if(layer.editable)throw new Error('編集できるレイヤーには専用の操作を使ってください。');if(!dirtyTiles.length)throw new Error('semantic raster operation has no dirty tiles');for(const hint of dirtyTiles){tileKey(hint.tileX,hint.tileY);if(!Number.isSafeInteger(hint.workUnits)||hint.workUnits<=0)throw new Error('invalid raster work estimate');}
    const ordinal=this.slotsValue.length,key=operationKey(this.idValue,ordinal),footprint=Object.freeze(dirtyTiles.map(x=>Object.freeze({layerId,tileX:x.tileX,tileY:x.tileY,bounds:Object.freeze({...x.bounds})})));
    const draft:SemanticOperationDraft=Object.freeze({kind:mutation.kind,schemaVersion:mutation.schemaVersion,targetEntityIds:Object.freeze([layer.id]),parameters:Object.freeze({...mutation.parameters}),
      algorithmVersionRefs:Object.freeze([...(mutation.algorithmVersionRefs??[])]),resourceRefs:Object.freeze([...(mutation.resourceRefs??[])]),sourceRevisionIds:Object.freeze([...(mutation.sourceRevisionIds??[this.baseValue])]),
      selectionSnapshotRefs:Object.freeze([...(mutation.selectionSnapshotRefs??[])]),resultValueRefs:Object.freeze([...(mutation.resultValueRefs??[])]),dirtyFootprint:footprint});
    this.slotsValue.push(Object.freeze({type:'semantic' as const,draft,layerId,key,dirtyTiles:Object.freeze(dirtyTiles.map(x=>Object.freeze({...x,bounds:Object.freeze({...x.bounds}),...(x.commandIndices?{commandIndices:Object.freeze([...x.commandIndices])}:{})})))}));return key;}
  /** Synchronous entry point for callers with already materialized output. */
  resizeDocument(width:number,height:number,kind:DocumentGeometryKind,layerPixels:ReadonlyMap<LayerId,GeometryPixels>,parameters:Readonly<Record<string,unknown>>={}){
    const stage=this.geometryStage(width,height,kind,parameters);
    if(layerPixels.size!==this.rootValue.rootLayerIds.length)throw new Error('each raster layer must be rebased');
    for(const id of this.rootValue.rootLayerIds){
      const pixels=layerPixels.get(id);
      if(!pixels)throw new Error('rebased raster dimensions mismatch');
      stage.layer(id).write(0,0,width,height,pixels);
    }
    stage.finish();
  }
  /** Read exactly one source layer at a time. No draft is published (even
   * to this transaction) until every layer has succeeded at the same head. */
  async resizeDocumentLayers(width:number,height:number,kind:DocumentGeometryKind,read:(id:LayerId)=>Promise<GeometryLayer>,parameters:Readonly<Record<string,unknown>>={}){
    const stage=this.geometryStage(width,height,kind,Object.freeze({...parameters}));
    for(const id of this.rootValue.rootLayerIds){
      const {write}=stage.layer(id);
      const source=await read(id);
      if(typeof source.pixels==='function'){
        if(source.x!==0||source.y!==0||source.width!==width||source.height!==height)throw Error('invalid geometry strips');
        for(let y=0;y<height;y+=CANONICAL_TILE_SIZE){
          const rows=Math.min(CANONICAL_TILE_SIZE,height-y);
          write(0,y,width,rows,await source.pixels(y,rows));
        }
      }else write(source.x,source.y,source.width,source.height,source.pixels);
    }
    stage.finish();
  }
  private geometryStage(width:number,height:number,kind:DocumentGeometryKind,parameters:Readonly<Record<string,unknown>>){
    this.open();if(this.slotsValue.length)throw new Error('geometry must be the only action in this transaction');
    if(!['document.crop','document.canvas-resize','document.image-resize'].includes(kind))throw new Error('unknown geometry action');
    if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>8192||height>8192)throw new Error('invalid canvas dimensions');
    if(this.rootValue.rootLayerIds.some(id=>{const layer=this.rootValue.getLayer(id);return layer.editable||layer.deformation||layer.imageLink;}))throw new Error('図形・文字・グラデーション・変形・参照画像を描画用に変換してから、作品の大きさを変更してください。');
    const T=CANONICAL_TILE_SIZE;
    const explicit=kind==='document.canvas-resize'&&(parameters.offsetX!==undefined||parameters.offsetY!==undefined);
    const xOffset=Number(parameters.offsetX),yOffset=Number(parameters.offsetY);
    if(explicit&&(!Number.isSafeInteger(xOffset)||!Number.isSafeInteger(yOffset)||Math.abs(xOffset)>8192||Math.abs(yOffset)>8192))
      throw Error('キャンバスの移動距離が正しくありません。');
    const layers=new Map<LayerId,LayerNode>(),blocks=new Map<LayerId,RasterWorkingSet>();
    const stageLayer=(id:LayerId)=>{
      const layer=this.rootValue.getLayer(id);
      if(layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')throw new Error('unsupported direct raster sample encoding');
      const empty=new RasterSurfaceManifest(layer.surface.descriptor);
      // Geometry rebase writes exact full pixels; it no longer needs a virtual fill.
      const {baseColor:_baseColor,...materialized}=layer;
      const mask=layer.vectorMask;
      let vectorMask=mask;
      if(mask){
        if(kind==='document.image-resize'){
          const scaleX=width/this.rootValue.width,scaleY=height/this.rootValue.height;
          vectorMask=transformLayerMask(mask,scaleX,scaleY,0,0);
        }else{
          const deltaX=width-this.rootValue.width,deltaY=height-this.rootValue.height,anchor=parameters.anchor;
          const shiftX=kind==='document.crop'?-Number(parameters.x??0):explicit?xOffset:anchor==='center'?Math.floor(deltaX/2):anchor==='top-right'||anchor==='bottom-right'?deltaX:0;
          const shiftY=kind==='document.crop'?-Number(parameters.y??0):explicit?yOffset:anchor==='center'?Math.floor(deltaY/2):anchor==='bottom-left'||anchor==='bottom-right'?deltaY:0;
          vectorMask=transformLayerMask(mask,1,1,shiftX,shiftY);
        }
      }
      layers.set(id,Object.freeze({...materialized,surface:empty,...(vectorMask?{vectorMask}:{})}));
      const working=new RasterWorkingSet(empty,this.doc._internal(CORE_INTERNAL).store);
      blocks.set(id,working);
      const write=(x:number,y:number,w:number,h:number,rgba:GeometryPixels|'white'|'base')=>{
        if(![x,y,w,h].every(Number.isSafeInteger)||Math.abs(x)>8192||Math.abs(y)>8192||w<1||h<1||w>8192||h>8192||
          (rgba==='white'?layer.baseColor!=='white':rgba==='base'?layer.baseColor==='white'||w!==this.rootValue.width||h!==this.rootValue.height:rgba.length!==w*h*4))throw Error('rebased raster dimensions mismatch');
        if(rgba==='base'){
          // For resolved layers, translate the sparse blocks themselves. Never
          // expose bytes outside the old bounds when enlarging a canvas.
          for(const [key,value] of layer.surface.tiles.entries()){
            if(value.mutations.length)throw Error('unresolved raster block');
            if(!value.baseBlockId)continue;
            const [sx,sy]=parseTileKey(key),left=x+sx*T,top=y+sy*T;
            if(sx<0||sy<0||left>=width||top>=height)continue;
            const right=Math.min(width,x+w,left+T),bottom=Math.min(height,y+h,top+T);
            if(right<=Math.max(0,left)||bottom<=Math.max(0,top))continue;
            if(left%T===0&&top%T===0&&right-left===T&&bottom-top===T){
              working.changed.set(tileKey(left/T,top/T),value.baseBlockId);continue;
            }
            for(let ty=Math.max(0,Math.floor(top/T));ty*T<bottom;ty++)for(let tx=Math.max(0,Math.floor(left/T));tx*T<right;tx++){
              const l=Math.max(tx*T,left),t=Math.max(ty*T,top);
              working.editTile(tx,ty,tile=>working.store.copyRGBA(value.baseBlockId!,tile,(t-ty*T)*T+l-tx*T,T,
                (t-top)*T+l-left,Math.min((tx+1)*T,right)-l,Math.min((ty+1)*T,bottom)-t));
            }
          }
          return;
        }
        const words=rgba!=='white'&&rgba.byteOffset%4===0?new Uint32Array(rgba.buffer,rgba.byteOffset,w*h):null;
        const right=Math.min(width,x+w),bottom=Math.min(height,y+h);
        for(let ty=Math.max(0,Math.floor(y/T));ty*T<bottom;ty++)for(let tx=Math.max(0,Math.floor(x/T));tx*T<right;tx++){
          const left=Math.max(tx*T,x),top=Math.max(ty*T,y),cols=Math.min((tx+1)*T,right)-left,rows=Math.min((ty+1)*T,bottom)-top;
          const start=(top-y)*w+left-x,dest=(top-ty*T)*T+left-tx*T,key=tileKey(tx,ty);
          // Reject all-zero spans and share matching immutable blocks before
          // allocating a destination tile. Include hidden RGB and edge padding.
          if(words){
            const old=dest===0?layer.surface.getBlockId(tx,ty):undefined;
            const match=working.store.classifyRGBA(old,words,start,w,cols,rows);
            if(match==='empty')continue;
            if(match==='shared'&&old){working.changed.set(key,old);continue;}
          }
          const tile=new Uint8Array(T*T*4);
          for(let row=0;row<rows;row++){
            const at=(dest+row*T)*4;
            if(rgba==='white')tile.fill(255,at,at+cols*4);
            else tile.set(rgba.subarray((start+row*w)*4,(start+row*w+cols)*4),at);
          }
          if(words||rgba==='white'||tile.some(v=>v!==0))working.changed.set(key,tile);
        }
      };
      return {write};
    };
    const finish=()=>{
      this.open();
      if(this.slotsValue.length||this.doc.head!==this.expectedHead)throw Error('stale geometry transaction');
      for(const [id,layer] of layers)this.updatesValue.set(id,layer);
      for(const [id,working] of blocks)if(working.changedTileCount){
        this.workingValue.set(id,working);this.slotsValue.push(Object.freeze({type:'working' as const,layerId:id}));
      }
      this.dimensionUpdate={width,height};
      this.slotsValue.push(Object.freeze({type:'dimensions' as const,kind,width,height,parameters:Object.freeze({...parameters,fromWidth:this.rootValue.width,fromHeight:this.rootValue.height,toWidth:width,toHeight:height})}));
    };
    return {layer:stageLayer,finish};
  }
  setArtworkGuides(input:readonly ArtworkGuide[]){
    this.open();
    if(this.slotsValue.length)throw Error('定規の変更は単独の操作で確定してください。');
    const guides=validateArtworkGuides(input);
    if(JSON.stringify(guides)===JSON.stringify(this.rootValue.artworkGuides))return false;
    this.slotsValue.push({type:'artwork-guides',guides});
    return true;
  }
  setDocumentInfo(input:DocumentInfo){
    this.open();
    if(this.slotsValue.length)throw new Error('Document info must start its own transaction');
    const info=validateDocumentInfo(input),old=this.rootValue.info;
    if(info.name===old.name&&info.author===old.author&&info.description===old.description&&info.dpi===old.dpi)return false;
    this.slotsValue.push({type:'document-info',info});
    return true;
  }
  renameLayer(id:LayerId,name:string){return this.meta(id,{name:name.trim()});}
  setLayerVisibility(id:LayerId,visible:boolean){return this.meta(id,{visible});}
  setLayerLocked(id:LayerId,locked:boolean){return this.meta(id,{locked});}
  setLayerBlend(id:LayerId,value:LayerBlend|null){
    const layer=this.updatesValue.get(id)??this.rootValue.getLayer(id);
    if(layer.baseColor==='white'&&value)throw new Error('白背景の合成モードは通常に固定されています。');
    const blend=validateLayerBlend(value),before=layer.blend??null;
    if(blend===before||(blend&&before&&blend.mode===before.mode&&blend.space===before.space&&blend.seed===before.seed&&JSON.stringify(blend.tone)===JSON.stringify(before.tone)&&JSON.stringify(blend.effect)===JSON.stringify(before.effect)&&JSON.stringify(blend.gradientMap)===JSON.stringify(before.gradientMap)&&JSON.stringify(blend.adjustment)===JSON.stringify(before.adjustment)))return false;
    return this.meta(id,{blend});
  }
  setVectorLayerMask(id:LayerId,mask:LayerMask|null){
    const layer=this.updatesValue.get(id)??this.rootValue.getLayer(id);
    if(layer.baseColor==='white')throw new Error('白背景は描画できるレイヤーに変えてからマスクを設定してください。');
    const groups=this.groupsValue??this.rootValue.layerGroups;
    if(layer.locked||layer.contentLocked||groups.some(group=>group.locked&&group.members.includes(id)))
      throw new Error('マスクを変える前にロックを解除してください。');
    const value=validateLayerMask(mask);
    if(value===(layer.vectorMask??null))return false;
    return this.meta(id,{vectorMask:value});
  }
  setLayerClipping(id:LayerId,enabled:boolean){
    const layer=this.rootValue.getLayer(id);
    if(layer.baseColor==='white')throw new Error('白背景にはクリッピングを設定できません。');
    const source=enabled?this.rootValue.availableClippingSource(id):null;
    if(enabled&&!source)throw new Error('同じグループにクリッピング元となる下のレイヤーがありません。');
    if((layer.clipSourceId??null)===(source?.id??null))return false;
    return this.meta(id,{clipSourceId:source?.id??null});
  }
  setLayerAlphaLocked(id:LayerId,alphaLocked:boolean){
    const layer=this.updatesValue.get(id)??this.rootValue.getLayer(id);
    if((layer.alphaLocked??false)===alphaLocked)return false;
    return this.meta(id,{alphaLocked});
  }
  setLayerContentLocked(id:LayerId,contentLocked:boolean){
    const layer=this.updatesValue.get(id)??this.rootValue.getLayer(id);
    return (layer.contentLocked??false)!==contentLocked&&this.meta(id,{contentLocked});
  }
  setLayerPositionLocked(id:LayerId,positionLocked:boolean){
    const layer=this.updatesValue.get(id)??this.rootValue.getLayer(id);
    if((layer.positionLocked??false)===positionLocked)return false;
    return this.meta(id,{positionLocked});
  }
  setLayerColorTag(id:LayerId,colorTag:LayerNode['colorTag']){
    this.open();
    const tag=parseLayerColorTag(colorTag),layer=this.updatesValue.get(id)??this.rootValue.getLayer(id);
    if((layer.colorTag??null)===tag)return false;
    return this.meta(id,{colorTag:tag});
  }
  setLayerOpacity(id:LayerId,opacity:number){
    if(!Number.isFinite(opacity)||opacity<0||opacity>1)throw new Error('invalid layer opacity');
    return this.meta(id,{opacity});
  }
  previewLayerStructure(){
    this.open();
    if(this.doc.head!==this.expectedHead||this.slotsValue.some(slot=>slot.type!=='groups'&&slot.type!=='reorder'&&slot.type!=='metadata'))
      throw Error('この操作の構造をプレビューできません。');
    const root=this.rootValue.withLayerState(this.updatesValue,this.rootOrderValue??this.rootValue.rootLayerIds,this.deletedValue);
    return this.groupsValue?root.withLayerGroups(this.groupsValue):root;
  }
  commit():CommitReceipt{this.open();try{return commitTransaction(this);}catch(e){this.failed=true;throw e;}}
  cancel(){if(this.closed)throw new Error('transaction closed');this.workingValue.clear();this.updatesValue.clear();this.slotsValue.length=0;this.rootOrderValue=null;this.dimensionUpdate=null;this.closed=true;}
  _internal(token:CoreInternalToken){if(token!==CORE_INTERNAL)throw new Error('invalid internal capability');return {doc:this.doc,base:this.baseValue,root:this.rootValue,id:this.idValue,resultId:this.resultId,expectedHead:this.expectedHead,working:this.workingValue,updates:this.updatesValue,slots:this.slotsValue,rootLayerIds:this.rootOrderValue,groups:this.groupsValue,comps:this.compsValue,deleted:this.deletedValue,dimensions:this.dimensionUpdate,hasChanges:()=>this.hasChanges(),close:()=>{this.closed=true;}};}
  private open(){if(this.closed)throw new Error('transaction closed');if(this.failed)throw new Error('transaction failed');}
  private editableRaster(id:LayerId){const layer=this.updatesValue.get(id)??this.rootValue.getLayer(id);if(layer.kind!=='raster')throw new Error('drawing target is not raster');if(layer.locked||layer.contentLocked||this.rootValue.groupsForLayer(id).some(group=>group.locked))throw new Error('drawing target is locked');return layer;}
  private hasChanges(){return this.slotsValue.length>0&&((this.updatesValue.size>0)||[...this.workingValue.values()].some(w=>w.changedTileCount>0)||this.slotsValue.some(x=>x.type==='semantic'||x.type==='structure'||x.type==='reorder'||x.type==='groups'||x.type==='comps'||x.type==='restore-revision'||x.type==='pin-revision'||x.type==='delete'||x.type==='dimensions'||x.type==='document-info'||x.type==='artwork-guides'));}
  private meta(id:LayerId,patch:Partial<Pick<LayerNode,'name'|'visible'|'locked'|'opacity'|'colorTag'|'positionLocked'|'contentLocked'|'alphaLocked'|'clipSourceId'|'vectorMask'|'blend'|'implicitRaster'|'editable'|'deformation'|'fillInk'|'lineRegions'|'imageLink'>>){
    this.open();
    const layer=this.updatesValue.get(id)??this.rootValue.getLayer(id);
    if(patch.name!==undefined&&(!patch.name||patch.name.length>4096))throw new Error('invalid layer name');
    const keys=Object.keys(patch) as (keyof typeof patch)[];
    if(keys.every(key=>patch[key]===layer[key]))return false;
    if(!this.slotsValue.some(slot=>slot.type==='metadata'&&slot.layerId===id)){
      this.slotsValue.push(Object.freeze({type:'metadata' as const,layerId:id}));
    }
    this.updatesValue.set(id,Object.freeze({...layer,...patch}));
    return true;
  }
}
