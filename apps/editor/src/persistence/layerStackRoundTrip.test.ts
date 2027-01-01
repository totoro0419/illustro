import {expect,it} from 'vitest';
import {CoreDocument,LAYER_BLEND_MODES} from '@illustro/core';
import {createPortableDocument,openPortableDocument} from './portable';

it('preserves 25 blend modes, their order, clipping, locks and selection through .illustro',async()=>{
  const doc=new CoreDocument({width:40,height:32});
  const ids=[doc.defaultRasterLayerId];
  expect(new Set(LAYER_BLEND_MODES).size).toBe(25);
  for(const [index,mode] of LAYER_BLEND_MODES.entries()){
    const tx=doc.begin(mode);
    if(index)ids.push(tx.addRasterLayerAbove(ids.at(-1)!));
    const id=ids[index]!;
    tx.setPixel(id,index,10,[index,200,128,191]);
    tx.setLayerBlend(id,{mode,space:'encoded',seed:index+1});
    tx.commit();
  }
  const before=doc.head,selected=ids[12]!;
  const change=doc.begin('保護とクリッピング');
  change.setLayerClipping(selected,true);
  change.setLayerAlphaLocked(selected,true);
  change.setLayerPositionLocked(ids[2]!,true);
  change.setLayerContentLocked(ids[3]!,true);
  change.setLayerLocked(ids[4]!,true);
  change.commit();
  const committed=doc.head;
  const preview=doc.begin('合成を取り消す');
  preview.setLayerBlend(selected,{mode:'difference',space:'encoded',seed:123});
  preview.cancel();
  expect(doc.head).toBe(committed);
  const file=await createPortableDocument({document:doc,selectedLayerId:selected});
  const opened=await openPortableDocument(file.bytes),copy=opened.document;
  expect(opened.selectedLayerId).toBe(selected);
  expect(copy.root.rootLayerIds).toEqual(doc.root.rootLayerIds);
  for(const [index,id] of ids.entries()){
    const layer=copy.root.getLayer(id);
    expect(layer.blend?.mode??'normal').toBe(LAYER_BLEND_MODES[index]);
    expect(layer.blend).toEqual(doc.root.getLayer(id).blend);
    expect(copy.readPixel(id,index,10)).toEqual([index,200,128,191]);
  }
  expect(copy.root.getLayer(selected).clipSourceId).toBe(ids[11]);
  expect(copy.root.getLayer(selected).alphaLocked).toBe(true);
  expect(copy.root.getLayer(ids[2]!).positionLocked).toBe(true);
  expect(copy.root.getLayer(ids[3]!).contentLocked).toBe(true);
  expect(copy.root.getLayer(ids[4]!).locked).toBe(true);
  copy.undo();expect(copy.head).toBe(before);
  expect(copy.root.getLayer(selected).clipSourceId).toBeFalsy();
  copy.redo();expect(copy.head).toBe(committed);
  expect(copy.root.getLayer(selected).clipSourceId).toBe(ids[11]);
});
