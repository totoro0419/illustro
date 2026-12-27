import type {DocumentRoot,LayerId} from '@illustro/core';

/** A plain raster can be shown directly at its original opacity. */
function simpleRasterOpacity(
  root:DocumentRoot,layerId:LayerId,target:'layer'|'selected'|'boundary'
):number|null{
  if(target==='boundary'||!root.rootLayerIds.includes(layerId)||!root.isLayerVisible(layerId))
    return null;
  const layer=root.getLayer(layerId),blend=layer.blend;
  const opacity=layer.opacity;
  if(!Number.isFinite(opacity)||opacity<=0||opacity>1||
    layer.baseColor==='white'||layer.vectorMask?.enabled||
    layer.imageLink||root.groupsForLayer(layerId).length||root.clippingSource(layerId))
    return null;
  if(blend&&(blend.mode!=='normal'||blend.space!=='encoded'||!!blend.tone||
    !!blend.effect?.enabled||!!blend.gradientMap||!!blend.adjustment))
    return null;
  return opacity;
}

// Normal layers above the edit already have their own static plane. Only
// compositing dependent on the moving pixels needs another full render.
export function needsTransformComposite(root:DocumentRoot,layerId:LayerId,target:'layer'|'selected'|'boundary'){
  if(target==='boundary')return false;
  if(simpleRasterOpacity(root,layerId,target)===null)return true;
  return root.rootLayerIds.slice(root.rootLayerIds.indexOf(layerId)+1).some(id=>
    root.isLayerVisible(id)&&root.getLayer(id).opacity>0&&simpleRasterOpacity(root,id,'layer')===null);
}

export function transformPreviewReplacementOpacity(
  root:DocumentRoot,layerId:LayerId,target:'layer'|'selected'|'boundary'
):number|null{
  const opacity=simpleRasterOpacity(root,layerId,target);
  if(opacity===null)return null;
  // Hidden layers and fully transparent layers above the edited layer do not
  // affect the displayed image, regardless of their place in the layer list.
  const index=root.rootLayerIds.indexOf(layerId);
  const hasVisibleLayerAbove=root.rootLayerIds.slice(index+1).some(id=>{
    if(!root.isLayerVisible(id))return false;
    const above=root.getLayer(id);
    return Number.isFinite(above.opacity)&&above.opacity>0;
  });
  return hasVisibleLayerAbove?null:opacity;
}

/** Compatibility predicate for callers interested only in whether the
 * replacement path is permitted. */
export function canReplaceTopmostTransformLayer(
  root:DocumentRoot,layerId:LayerId,target:'layer'|'selected'|'boundary'
):boolean{
  return transformPreviewReplacementOpacity(root,layerId,target)!==null;
}

/** Restore the saved visibility automatically when a transform preview closes. */
export function originalVisibleWithTransformPreview(
  visible:boolean,layerId:LayerId,replacementLayerId:LayerId|null
):boolean{
  return visible&&layerId!==replacementLayerId;
}
