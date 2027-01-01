// Optional component measurement. Run the same file on both builds from
// repo root. Excludes GPU, UI and persistence. No speed assertion.
import {appendFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {defaultOwnershipTransfer} from '../../packages/core/src/raster/store';
import {LineIndex} from '../../apps/editor/src/fill/lineIndex';
import {splitSource,joinSource} from '../../apps/editor/src/fill/sourceBlocks';
import {coverage} from '../../apps/editor/src/fill/coverage';
import {paintRuns} from '../../apps/editor/src/fill/paintRuns';
import {rememberInk,originalInk} from '../../apps/editor/src/fill/ink';

it.skipIf(!process.env.FILL_PROFILE_LOG)('checks exact separated ink and profiles large transparent interiors',()=>{
 for(const size of [1200,4000])for(let round=1;round<=3;round++){
  let transferred=0;
  const doc=new CoreDocument({width:size,height:size,transfer:{transferBatch(buffers){
   transferred+=buffers.reduce((sum,b)=>sum+b.length,0);
   return defaultOwnershipTransfer.transferBatch(buffers);
  }}});
  const id=doc.defaultRasterLayerId,source=new Uint8Array(size*size*4);
  for(let x=Math.floor(size*.35);x<Math.floor(size*.65);x++)
   for(let y=590;y<598;y++)source[(y*size+x)*4+3]=130;
  const seed=doc.begin('ink');seed.replaceLayerRaster(id,source);seed.commit();
  transferred=0;
  const options={method:'line' as const,gap:Math.min(20,Math.max(8,Math.round(size/160))),
   autoGap:true,tolerance:15,contiguous:true,underpaint:true,erase:false,color:'#522199',opacity:1,closedOnly:false};
  const result:Record<string,number>={size,round};
  let start=performance.now();
  const mark=(name:string)=>{const end=performance.now();result[name]=+(end-start).toFixed(1);start=end;};
  const pieces=splitSource(source,size,size)!;
  const ref=joinSource(pieces,size,size);mark('splitAndJoin');
  const index=new LineIndex(size,size);
  index.update(ref,15,options.gap,undefined,new Set(pieces.map(p=>p.id)),true);mark('classify');
  const choice=index.select(options,[{x:20,y:20}]);
  const runs=coverage(index,choice,options,null,source);mark('mask');
  const patch=paintRuns(source,size,size,runs,options,false,source)!;mark('paint');
  const fill=doc.begin('ink+fill');fill.patchLayerRasterTiles(id,patch.blocks,patch.next);mark('stage');
  const state=rememberInk(source,size,size,patch);mark('remember');
  fill.setFillInk(id,state);fill.commit();mark('commit');
  const pixels=doc.readBaseRasterPixels(id);
  const lines=originalInk(pixels,size,size,state);
  expect(Buffer.from(lines).equals(Buffer.from(source))).toBe(true);
  expect([...pixels.slice(0,4)]).toEqual([82,33,153,255]);
  appendFileSync(process.env.FILL_PROFILE_LOG!,JSON.stringify({...result,transferred})+'\n');
 }
},120000);
