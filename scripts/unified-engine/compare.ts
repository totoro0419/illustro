// Copy to apps/editor/src/compare.test.ts in each disposable build tree.
// Run vitest run src/compare.test.ts, one tree at a time. Hash outside timers.
import {it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {CoreDocument} from '@illustro/core';
import {applyRasterEffects} from './effects/rasterFilters';
import {newEffect,rasterEffects,type RasterEffect,type EffectStep} from './effects/rasterSettings';
import {parseCube} from './effects/imageEffectResources';
import {transformRaster,initialTransform} from './transform/geometry';
const digest=(v:Uint8Array|Uint8ClampedArray)=>createHash('sha256').update(v).digest('hex');
import {appendFileSync} from 'node:fs';
const report=(v:object)=>appendFileSync('measure.jsonl',JSON.stringify(v)+'\n');
it('full raster comparison',()=>{
 const w=297,h=253,src=new Uint8Array(w*h*4),mask=new Uint8Array(w*h);
 let state=311;
 for(let i=0;i<src.length;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;src[i]=state>>>24;}
 for(let i=0;i<w*h;i++)if(i%w<65&&i/w<83)mask[i]=i%256;
 const hashes:Record<string,string>={};
 const kinds=Object.keys(rasterEffects) as RasterEffect[];
 expect(kinds).toHaveLength(36);
 for(const kind of kinds){
  let step:EffectStep=newEffect(kind);
  if(kind==='lut')step={...step,resource:parseCube('LUT_3D_SIZE 2\n0 0 0\n0 1 0\n1 0 0\n1 1 0\n0 0 1\n0 1 1\n1 0 1\n1 1 1','swap.cube')};
  if(kind==='displace')step={...step,resource:{kind:'displacement',width:1,height:1,name:'test.png',bytes:btoa(String.fromCharCode(255,128))}};
  if(kind==='brightness')step={...step,values:[23,35,0]};
  if(kind==='levels')step={...step,values:[12,230,1.2,7,245,0]};
  if(kind==='curves')step={...step,values:[0,64,20,128,60,192,160]};
  if(kind==='temperature')step={...step,values:[62,-41]};
  const small=src.slice(0,59*53*4);
  hashes[kind]=digest(applyRasterEffects(small,59,53,[step],null));
  hashes[kind+'Mask']=digest(applyRasterEffects(src,w,h,[{...step,strength:74,blend:'multiply'}],mask));
 }
 const stack=[newEffect('gaussian'),newEffect('outline'),newEffect('box'),newEffect('invert')];
 for(const lock of [true,false])hashes['stack'+lock]=digest(applyRasterEffects(src,w,h,stack,mask,lock));
 for(const interpolation of ['area','nearest','bilinear'] as const)
  for(const dx of [-128,0,7])hashes[interpolation+dx]=digest(transformRaster(src,w,h,{...initialTransform,dx,dy:5,interpolation}));
 report({hashes,settings:Object.values(rasterEffects).reduce((n,e)=>n+e.parameters.length,0)});
},120000);
it('4000 square sparse effects, dense moves, and 13 dense Core layers',()=>{
 const n=4000,src=new Uint8Array(4*n*n);
 for(let y=0;y<n;y++)src.fill(123,(n*y+1900)*4,(n*y+2100)*4);
 const cases=[
  ['gaussian',()=>applyRasterEffects(src,n,n,[newEffect('gaussian')],null)],
  ['move',()=>transformRaster(src,n,n,{...initialTransform,dx:49,dy:-37})],
  ['levels',()=>applyRasterEffects(src,n,n,[{...newEffect('levels'),values:[12,230,1.2,7,245,0]}],null)]
 ] as const;
 for(const [name,run] of cases){
  if(name==='move')for(let i=0;i<src.length;i+=4){src[i]=i>>6;src[i+1]=i>>12;src[i+2]=i>>17;src[i+3]=171;}
  for(let trial=1;trial<=3;trial++){
   const start=performance.now(),out=run(),ms=performance.now()-start;
   report({name,trial,ms,hash:digest(out)});
  }
 }
 const d=new CoreDocument({width:n,height:n});let id=d.defaultRasterLayerId;
 for(let layer=0;layer<13;layer++){
  if(layer)id=d.addRasterLayerAbove(id).layerId;
  src[3]=layer+1;
  const tx=d.begin('dense');tx.replaceLayerRaster(id,src);tx.commit();
 }
 expect(d.root.rootLayerIds).toHaveLength(13);
 for(let trial=1;trial<=3;trial++){
  src[0]=trial;const start=performance.now();
  const tx=d.begin('change');tx.replaceLayerRaster(id,src);const receipt=tx.commit(),ms=performance.now()-start;
  const mid=performance.now();d.undo();d.redo();const switchMs=performance.now()-mid;
  const at=performance.now();d.capturePersistenceSnapshot();const snapshotMs=performance.now()-at;
  expect(d.readPixel(id,0,0)[0]).toBe(trial);
  report({name:'dense13',trial,ms,switchMs,snapshotMs,bytes:d.canonicalRasterBytes,blocks:receipt.changedBlockIds.length});
 }
},180000);
