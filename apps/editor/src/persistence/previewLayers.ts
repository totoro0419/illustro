import type {LayerGroup,LayerNode} from '@illustro/core';
import type {WorkEntry} from './workLibrary';

type StackLayer=Pick<LayerNode,'visible'|'opacity'|'clipSourceId'|'vectorMask'|'blend'|'baseColor'> &
 {surface:{descriptor:{surfaceId:string}}};

// This marker can only be set if the catalog has every property needed
// to reproduce the original composite, both at initial binding and on Undo.
export function previewLayer(layer:StackLayer,groups:readonly LayerGroup[]):NonNullable<WorkEntry['previewLayers']>[number]{
  const simple=!layer.clipSourceId&&!layer.vectorMask?.enabled&&!layer.blend&&!groups.some(group=>group.compositing==='isolated');
  return {surfaceId:layer.surface.descriptor.surfaceId,visible:layer.visible&&groups.every(group=>group.visible),
    opacity:layer.opacity,...(layer.baseColor?{baseColor:layer.baseColor}:{}),...(simple?{simpleStack:true}:{})};
}
