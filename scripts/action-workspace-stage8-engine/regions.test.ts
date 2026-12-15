// node_modules/.bin/vitest run scripts/action-workspace-stage8-engine/regions.test.ts
import {appendFileSync} from 'node:fs';
import {it,expect} from 'vitest';
import {LineIndex} from '../../apps/editor/src/fill/lineIndex';
import {buildRegions,fillMask,colorMask,type FillSettings} from '../../apps/editor/src/fill/pixels';
import {coverage,expandMask} from '../../apps/editor/src/fill/coverage';
import {paintRuns} from '../../apps/editor/src/fill/paintRuns';
it('compares whole-image, 128 and 256 on the same 4000px line drawing',()=>{
 const w=4000,a=new Uint8Array(w*w*4);
 for(let i=0;i<w;i++)for(const j of [30,1000,1800,2990,3975]){
  a[(j*w+i)*4+3]=255;a[(i*w+j)*4+3]=255;
 }
 const pts=[{x:1050,y:1400}],s:FillSettings={method:'line',tolerance:15,gap:0,opacity:1,erase:false,closedOnly:true,color:'#b18195',contiguous:true};
 const now=()=>performance.now();
 for(const side of [0,128,256])for(let rep=0;rep<5;rep++){
  const start=now();
  const index=new LineIndex(w,w,side||256);
  const g=side?null:buildRegions(a,w,w,15,0,[],true);
  if(side)index.update(a,15,0);
  const ready=now();
  const runs=side?coverage(index,index.select(s,pts),s,null,a):null;
  const mask=runs?null:fillMask(a,w,w,s,pts,g,null);
  const selected=now();
  const delta=runs?paintRuns(a,w,w,runs,s,false):null;
  const pixels=mask?colorMask(a,mask,s,false):null;
  const painted=now();
  const alpha=mask?.alpha??expandMask(runs!,w,w).alpha;
  expect(alpha.every((v,i)=>v===+(i%w>1000&&i%w<1800&&Math.floor(i/w)>1000&&Math.floor(i/w)<1800)*255)).toBe(true);
  if(pixels)expect(pixels[4*(w*1400+1050)]).toBe(177);
  else expect(delta?.changed?.length).toBeGreaterThan(0);
  a[(1400*w+1800)*4+3]=0;
  const door=now();
  if(side)index.update(a,15,0,[Math.floor(1400/side)*index.columns+Math.floor(1800/side)]);
  const other=side?null:buildRegions(a,w,w,15,0,[],true);
  const merged=now();
  expect(side?index.at(1200,1400)===index.at(2100,1400):other!.labels[w*1400+1200]===other!.labels[w*1400+2100]).toBe(true);
  a[(1400*w+1800)*4+3]=255;
  const split=now();
  if(side)index.update(a,15,0,[Math.floor(1400/side)*index.columns+Math.floor(1800/side)]);
  else buildRegions(a,w,w,15,0,[],true);
  const end=now();
  if(process.env.REGION_LOG)appendFileSync(process.env.REGION_LOG,JSON.stringify({side,rep,prepare:ready-start,select:selected-ready,paint:painted-selected,merge:merged-door,split:end-split,rectangles:runs?runs.length/5:null,selectedPixels:799*799})+'\n');
 }
},120000);
