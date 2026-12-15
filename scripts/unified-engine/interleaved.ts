// Copy to apps/editor/src/interleaved.test.ts in the new disposable build.
// Keep the unmodified stage8 checkout in old/ under the same repository root.
import {it,expect} from 'vitest';
import {writeFileSync} from 'node:fs';
import {CoreDocument as Reference} from '../../../old/packages/core/src/index';
import {CoreDocument as Unified} from '@illustro/core';

it('alternates two dense 13-layer documents on one CPU, including reversed order',()=>{
 const n=4000,source=new Uint8Array(n*n*4);
 for(let i=0;i<source.length;i+=4){
  source[i]=i>>6;source[i+1]=i>>12;source[i+2]=i>>17;source[i+3]=171;
 }
 function seed(Document:typeof Unified){
  const d=new Document({width:n,height:n});
  let id=d.defaultRasterLayerId;
  for(let i=0;i<13;i++){
   if(i)id=d.addRasterLayerAbove(id).layerId;
   source[3]=i+1;
   const t=d.begin('dense');t.replaceLayerRaster(id,source);t.commit();
  }
  expect(d.root.rootLayerIds).toHaveLength(13);
  return (value:number)=>{
   source[0]=value;
   const a=performance.now(),t=d.begin('replace');
   t.replaceLayerRaster(id,source);
   const receipt=t.commit(),b=performance.now();
   d.capturePersistenceSnapshot();
   const c=performance.now();
   expect(d.readPixel(id,0,0)[0]).toBe(value);
   return {replace:b-a,snapshot:c-b,blocks:receipt.changedBlockIds.length,bytes:d.canonicalRasterBytes};
  };
 }
 const run={stage8:seed(Reference as unknown as typeof Unified),unified:seed(Unified)};
 const rows=[];
 for(let round=1;round<=6;round++){
  const order=['stage8','unified'] as const;
  for(const name of round%2?order:[...order].reverse())rows.push({name,round,...run[name](round)});
 }
 writeFileSync('interleaved.json',JSON.stringify(rows,null,2));
},150000);
