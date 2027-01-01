import {expandTiles} from './layoutRaster';
import {overTransparent} from './sourceLease';
import type {CoreDocument,LayerId,RasterPixelTiles,RevisionId} from '@illustro/core';
import {captureExport,renderFrozenArtwork} from '../export/basicExport';
import {splitSource,joinSource} from '../fill/sourceBlocks';
import type {MaskData} from '../selection/mask';
import type {SelectionWorkbench} from '../selection/panel';
import type {AffineDetails} from './affineDetails';
import {initialTransform,type Transform} from './geometry';

type Paste={revision:RevisionId;layer:LayerId;base:Uint8Array;top:Uint8Array;initial?:Transform};
type Movement={before:WeakRef<MaskData>;after:WeakRef<MaskData>};
type Source={revision:RevisionId;layer:LayerId;data:Uint8Array|RasterPixelTiles|NonNullable<ReturnType<typeof splitSource>>};

/** Transient pixels never go into history. The clipboard itself spans documents,
 * its floating placement and the outline that follows a duplicate do not. */
class TransformSources {
  private original:Source|undefined;
  private floating:Paste|undefined;
  private duplicate:{head:RevisionId;layer:LayerId;selection:WeakRef<MaskData>}|undefined;
  private readonly moves=new Map<RevisionId,Movement>();
  // A duplicate's pixels already contain the feathering. Keep its original
  // outline only while a live selection still has skipped poses to replay.
  private readonly copyOutlines=new WeakMap<MaskData,MaskData>();

  rememberOriginal(revision:RevisionId,layer:LayerId,pixels:Uint8Array,width:number,height:number){
    // Preserve the existing 16 MiB ceiling. Dense larger sources use frozen export.
    const data=pixels.byteLength<=16*1024*1024?pixels.slice():splitSource(pixels,width,height);
    this.original=data?{revision,layer,data}:undefined;
  }
  // Ownership of completed GPU readbacks stays here. Never transfer the
  // underlying buffers; workers borrow a pair of reusable pages.
  rememberTiles(revision:RevisionId,layer:LayerId,data:RasterPixelTiles){
    const buffers=new Set(data.tiles.map(t=>t.pixels.buffer));
    let bytes=0;
    for(const b of buffers)bytes+=b.byteLength;
    this.original=bytes<=16*1024*1024?{revision,layer,data}:undefined;
  }
  readTiles(revision:RevisionId,layer:LayerId){
    const hit=this.original;
    if(hit?.revision===revision&&hit.layer===layer&&'tileSize' in hit.data)return hit.data;
  }
  readOriginal(artwork:CoreDocument,revision:RevisionId,layer:LayerId){
    const source=this.original;
    if(source?.revision!==revision||source.layer!==layer)return;
    if(source.data instanceof Uint8Array)return source.data.slice();
    if('tileSize' in source.data)return expandTiles(source.data);
    const {width,height}=artwork.revision(revision).root;
    return joinSource(source.data,width,height);
  }

  pasted(head:RevisionId,layer:LayerId,pixels:Pick<Paste,'base'|'top'>|undefined,duplicate:MaskData|null){
    this.floating=pixels?{...pixels,revision:head,layer}:undefined;
    this.duplicate=duplicate?{head,layer,selection:new WeakRef(duplicate)}:undefined;
  }
  clearPaste(){this.floating=undefined;this.duplicate=undefined;}
  placement(head:RevisionId,layer:LayerId,active:MaskData|null){
    if(this.floating?.revision!==head)this.floating=undefined;
    const copy=this.duplicate;
    const copied=copy?.head===head&&copy.layer===layer&&copy.selection.deref()===active?active:null;
    return {copied,floating:this.floating?.layer===layer?this.floating:undefined};
  }
  movedPaste(source:Paste,revision:RevisionId,initial:Transform,top=source.top){
    if(this.floating===source)this.floating={...source,revision,initial,top};
  }

  followsMove(head:RevisionId,mask:MaskData){return this.moves.get(head)?.after.deref()===mask;}
  private store(id:RevisionId,pair:Movement){
    this.moves.set(id,pair);
    if(this.moves.size>128)this.moves.delete(this.moves.keys().next().value!);
  }
  moved(id:RevisionId,before:MaskData,after:MaskData,copyOutline?:MaskData|null){
    // Borrow the immutable alpha bytes. Holding the mask object itself
    // would chain WeakMap keys when the same selection is copied repeatedly.
    if(copyOutline)this.copyOutlines.set(after,{...copyOutline});
    this.store(id,{before:new WeakRef(before),after:new WeakRef(after)});
  }
  copyOutline(id:RevisionId){
    const after=this.moves.get(id)?.after.deref();
    return after&&this.copyOutlines.get(after);
  }
  restore(id:RevisionId,backwards:boolean,selection:SelectionWorkbench|undefined){
    const move=this.moves.get(id);
    if(!move)return;
    const expected=(backwards?move.after:move.before).deref(),next=(backwards?move.before:move.after).deref();
    if(expected&&next&&selection?.active()===expected)selection.replaceActive(next);
  }
  // The new sibling revision cuts one previously coalesced move in two.
  splitMove(id:RevisionId,mid:RevisionId,details:AffineDetails,selection:SelectionWorkbench|undefined,remainingOutline?:MaskData){
    const pair=this.moves.get(id),moved=details.selection;
    if(!pair||!moved)return;
    const after=pair.after.deref();
    if(after)this.copyOutlines.delete(after);
    if(remainingOutline)this.copyOutlines.set(moved,remainingOutline);
    const ref=new WeakRef(moved);
    this.moves.delete(id);
    this.store(mid,{before:pair.before,after:ref});
    this.store(id,{before:ref,after:pair.after});
    if(selection&&selection.active()===after)selection.replaceActive(moved,details.bounds);
  }
}

const sources=new WeakMap<CoreDocument,TransformSources>();
export function transformSources(artwork:CoreDocument){
  let state=sources.get(artwork);
  if(!state){state=new TransformSources();sources.set(artwork,state);}
  return state;
}
export function releaseTransformSources(artwork:CoreDocument){sources.delete(artwork);}

export async function originalTransformPixels(artwork:CoreDocument,original:ReturnType<CoreDocument['root']['getLayer']>,revision:RevisionId){
  const cached=sources.get(artwork)?.readOriginal(artwork,revision,original.id);
  if(cached)return cached;
  const frozen=captureExport(artwork,original.id,revision),surfaceId=original.surface.descriptor.surfaceId;
  const strokes=frozen.strokes.filter(item=>item.surfaceId===surfaceId);
  const basePixels=frozen.basePixels?.filter(item=>item.surfaceId===surfaceId)??[];
  if(!strokes.length){
    // A frozen base getter gives us an independent revision snapshot. A
    // normal layer over an empty canvas only clears hidden zero-alpha RGB.
    const pixels=basePixels[0]?.pixels;
    if(!pixels)return new Uint8Array(frozen.width*frozen.height*4);
    return overTransparent(pixels);
  }
  const image=await renderFrozenArtwork({...frozen,layers:[{surfaceId,visible:true,opacity:1}],strokes,basePixels});
  return new Uint8Array(image.buffer,image.byteOffset,image.byteLength);
}

export function savedTransformSettings(saved:NonNullable<ReturnType<CoreDocument['root']['getLayer']>['deformation']>):Transform{
  return {...initialTransform,mode:saved.mode,interpolation:saved.interpolation,
    ...('affine' in saved?saved.affine:'strokes' in saved?{liquify:saved.strokes}:
      'mesh' in saved?{mesh:{bounds:saved.bounds,controls:saved.mesh}}:
        {quadrilateral:{bounds:saved.bounds,corners:saved.corners}})};
}
