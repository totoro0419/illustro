import {expect,it} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {fullSelection} from '../selection/mask';
import type {SelectionWorkbench} from '../selection/panel';
import {initialTransform} from './geometry';
import {originalTransformPixels,releaseTransformSources,transformSources} from './sources';

it('keeps transform sources isolated, returns independent pixels and drops placement on document release',async()=>{
  const doc=new CoreDocument({width:32,height:32}),id=doc.defaultRasterLayerId;
  const state=transformSources(doc),pixels=new Uint8Array(32*32*4);pixels[0]=97;
  const alpha=fullSelection(32,32);
  state.rememberOriginal(doc.head,id,pixels,32,32);
  state.pasted(doc.head,id,{base:pixels,top:pixels},alpha);
  pixels[0]=0;
  const first=await originalTransformPixels(doc,doc.root.getLayer(id),doc.head);
  expect(first[0]).toBe(97);
  first[0]=255;
  expect((await originalTransformPixels(doc,doc.root.getLayer(id),doc.head))[0]).toBe(97);
  expect(state.placement(doc.head,id,alpha).copied).toBe(alpha);
  expect(state.placement(doc.head,id,fullSelection(32,32)).copied).toBeNull();
  const other=new CoreDocument({width:32,height:32});
  expect(transformSources(other).placement(doc.head,id,alpha).floating).toBeUndefined();
  releaseTransformSources(doc);
  expect(transformSources(doc).placement(doc.head,id,alpha).floating).toBeUndefined();
  expect(transformSources(doc).readOriginal(doc,doc.head,id)).toBeUndefined();
});

it('does not resurrect a discarded floating paste when a previous move finishes',()=>{
  const doc=new CoreDocument({width:8,height:8}),id=doc.defaultRasterLayerId,state=transformSources(doc);
  state.pasted(doc.head,id,{base:new Uint8Array(256),top:new Uint8Array(256)},null);
  const paste=state.placement(doc.head,id,null).floating!;
  expect(paste).toBeDefined();
  state.clearPaste();
  state.movedPaste(paste,doc.head,initialTransform);
  expect(state.placement(doc.head,id,null).floating).toBeUndefined();
});

it('tracks intermediate Undo and Redo poses without replacing a new user selection',()=>{
  const doc=new CoreDocument({width:8,height:8}),state=transformSources(doc);
  const [before,mid,after,replacement]=[0,1,2,3].map(()=>fullSelection(8,8));
  let active=after!;
  const selection={active:()=>active,replaceActive:mask=>{active=mask;}} as SelectionWorkbench;
  const middle=doc.head,tx=doc.begin('move');
  tx.setPixel(doc.defaultRasterLayerId,1,1,[255,0,0,255]);tx.commit();
  state.moved(doc.head,before!,after!);
  state.splitMove(doc.head,middle,{selection:mid!},selection);
  expect(active).toBe(mid);
  state.restore(middle,true,selection);
  expect(active).toBe(before);
  state.restore(middle,false,selection);
  expect(active).toBe(mid);
  state.restore(doc.head,false,selection);
  expect(active).toBe(after);
  active=replacement!;
  state.restore(doc.head,true,selection);
  expect(active).toBe(replacement);
});
