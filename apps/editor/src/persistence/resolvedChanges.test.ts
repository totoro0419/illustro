import {it,expect} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {resolvedChanges} from './resolvedChanges';

it('limits the new checkpoint to immutable differences, including removal, reversed edits and a clipped corner',()=>{
 const doc=new CoreDocument({width:701,height:535}),id=doc.defaultRasterLayerId;
 const top=doc.addRasterLayerAbove(id).layerId;
 const fill=doc.begin('dots');
 fill.setPixel(id,690,534,[23,41,12,255]);fill.setPixel(id,0,0,[54,22,23,255]);
 fill.setPixel(top,400,12,[8,8,7,255]);fill.commit();
 const base=doc.head;
 expect(resolvedChanges(doc,base)).toBeUndefined();
 const move=doc.begin('move');
 move.setPixel(id,690,534,[0,0,0,0]);
 move.setPixel(id,365,395,[23,41,12,255]);
 move.commit();
 const head=doc.head,expected=new Map([[doc.root.getLayer(id).surface.descriptor.surfaceId,
  new Set(['4,4','5,4','2,2','3,2','2,3','3,3'])]]);
 expect(resolvedChanges(doc,base)).toEqual(expected);
 doc.undo();expect(resolvedChanges(doc,head)).toEqual(expected);
 const opacity=doc.begin('opacity');opacity.setLayerOpacity(id,.5);opacity.commit();
 expect(resolvedChanges(doc,base)).toEqual(new Map());
});
it('asks for a complete seed when a different layer carries live paint or the surface cannot be matched',()=>{
 const doc=new CoreDocument({width:256,height:256}),id=doc.defaultRasterLayerId,base=doc.head;
 const ink=doc.begin('stroke');
 ink.recordRasterOperation(id,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
  {tileX:0,tileY:0,bounds:{x0:0,y0:0,x1:1,y1:1},workUnits:1,commandIndices:[0]}
 ]);
 ink.commit();
 expect(resolvedChanges(doc,base)).toBeUndefined();
 const marked=doc.head;
 doc.addRasterLayerAbove(id);
 expect(resolvedChanges(doc,marked)).toBeUndefined();
});
