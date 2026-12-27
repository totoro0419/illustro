import {expect,it} from 'vitest';
import {LineIndex,PATH_MARK} from './lineIndex';
import {buildRegions,colorMask,fillMask,type FillSettings} from './pixels';
import {coverage,expandMask,packMask,rectangles} from './coverage';
import {paintRuns} from './paintRuns';
import {RunPreview} from './runPreview';
import {ExactColorFillPreview} from './liveExactPreview';

const plain:FillSettings={method:'line',tolerance:15,gap:0,color:'#537aab',opacity:1,erase:false,closedOnly:true,contiguous:true};
const W=573,H=315;
function scene(){
 const data=new Uint8Array(W*H*4);
 function box(l:number,t:number,r:number,b:number,a=255){
  for(let x=l;x<=r;x++)for(const y of [t,b])data[(y*W+x)*4+3]=a;
  for(let y=t;y<=b;y++)for(const x of [l,r])data[(y*W+x)*4+3]=a;
 }
 box(3,4,W-4,H-4,140);box(256,4,256,H-4);
 box(50,50,254,256);box(58,65,230,228);box(511,130,513,132);
 box(300,5,478,284);box(301,6,477,283);
 return data;
}
function check(index:LineIndex,data:Uint8Array,gap=0){
 const {width:w,height:h}=index;
 const ref=buildRegions(data,w,h,15,gap,[],true);
 expect(index.regions.length).toBe(ref.count);
 const sizes=new Uint32Array(ref.count+1);
 for(let i=0;i<w*h;i++){
  const id=ref.labels[i]!,p=index.at(i%w,Math.floor(i/w));
  if((p?.id??0)!==id||!!p?.outside!==!!ref.external[id])throw Error('mismatch at '+i);
  sizes[id]!++;
 }
 for(const r of index.regions)if(sizes[r.id]!==r.area)throw Error('area mismatch');
}
it('joins, splits and reconnects distant islands through one pixel at a tile seam',()=>{
 const data=scene(),index=new LineIndex(W,H);
 index.update(data,15,0);check(index,data);
 const connected=()=>index.at(10,10)===index.at(270,10);
 expect(connected()).toBe(false);
 for(const a of [0,190,0,255]){
  data[(256*W+256)*4+3]=a;
  expect(index.update(data,15,0,[4])).toBe(1);check(index,data);expect(connected()).toBe(!a);
 }
 data[(4*W+257)*4+3]=0;index.update(data,15,0,[1]);check(index,data);
 expect(index.at(270,10)?.outside).toBe(true);
 check(index,data);index.update(data,15,3,[1]);check(index,data,3);
});
it('random brush edits and opaque-corner changes match full relabelling',()=>{
 const w=123,h=81,a=new Uint8Array(w*h*4),index=new LineIndex(w,h,16);
 let seed=753;
 function rnd(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;}
 for(let i=0;i<w*h;i++)if(rnd()%13<6)a[i*4+3]=130;
 index.update(a,15,0);
 for(let n=0;n<24;n++){
  const x=rnd()%w,y=rnd()%h;
  a[(y*w+x)*4+3]!^=130;index.update(a,15,0,[(x>>4)+(y>>4)*index.columns]);check(index,a);
 }
 for(const p of [0,w-1,w*(h-1)])a.fill(255,p*4,p*4+4);
 index.update(a,15,0,[0,7,40]);check(index,a);
});
it('compares exact closed lassos, nested holes, crescent, one pixel island and blank shape',()=>{
 const a=scene(),index=new LineIndex(W,H);index.update(a,15,0);
 const g=buildRegions(a,W,H,15,0,[],true);
 const s={...plain,method:'lasso-closed' as const,emptyLoopAsShape:true};
 for(const [x,y,X,Y] of [[0,0,W,H],[254.25,3.6,571,314],[510.2,129,512.7,132],[55,60,240,230],[56,60,70,80],[52,51,57,63]] as const){
  const pts=[{x,y},{x:X,y:y+.3},{x:X,y:Y},{x,y:Y}];
  const expected=fillMask(a,W,H,s,pts,g,null);
  const mask=expandMask(coverage(index,index.select(s,pts),s,null,a),W,H);
  expect(mask.alpha.every((v,i)=>v===expected.alpha[i])).toBe(true);
 }
});
it('edge halo, selection, alpha lock, compositing, erasure, colour and all history bytes match',()=>{
 const a=scene(),index=new LineIndex(W,H);index.update(a,15,0);
 const g=buildRegions(a,W,H,15,0,[],true),pts=[{x:340,y:82}],target=Uint8Array.from(a,(_,i)=>i*79%256);
 const selection={width:W,height:H,alpha:Uint8Array.from(g.walls,(_,i)=>i%251)};
 for(const opt of [{},{opacity:.4},{erase:true},{condition:'transparent' as const},{condition:'color' as const},
   {edge:-7,edgeShape:'round' as const,antialias:true},{edge:-24},{edge:1},{antialias:true},{method:'color' as const}]){
  const s={...plain,...opt},isColor=s.method==='color';
  const expected=fillMask(a,W,H,s,pts,isColor?null:g,selection,undefined,target);
  const runs=isColor?packMask(expected):coverage(index,index.select(s,pts),s,selection,target);
  expect(expandMask(runs,W,H).alpha.every((v,i)=>v===expected.alpha[i])).toBe(true);
  for(const lock of [true,false]){
   const output=colorMask(target,expected,s,lock),patch=paintRuns(target,W,H,runs,s,lock);
   const result=target.slice();
   for(const [tiles,ref] of [[patch?.next,output],[patch?.previous,target]] as const){
    for(const tile of tiles??[]){
     const [x=0,y=0]=tile.key.split(',').map(n=>128*Number(n));
     for(let j=0;j<128&&j+y<H;j++)result.set(tile.pixels.subarray(j*512,j*512+4*Math.min(128,W-x)),((y+j)*W+x)*4);
    }
    expect(result.every((v,i)=>v===ref[i])).toBe(true);
   }
  }
 }
});
it('expansion covers ink but stops before an unselected neighbour',()=>{
 const a=scene(),index=new LineIndex(W,H);index.update(a,15,0);
 const s={...plain,edge:10},m=expandMask(coverage(index,index.select(s,[{x:255,y:66}]),s,null,a),W,H);
 expect([255,256,257].map(x=>m.alpha[66*W+x])).toEqual([255,255,0]);
});
it('adds and removes preview regions with original sampling',()=>{
 const source=scene(),index=new LineIndex(W,H);index.update(source,15,0);
 const ctx={source,target:source,width:W,height:H,selection:null,alphaLocked:false,asSelection:false};
 const preview=new RunPreview(ctx),ref=new ExactColorFillPreview(ctx);
 for(const path of [[11],[11,270],[270],[512]]){
  const pts=path.map(x=>({x,y:131}));
  const a=preview.render(plain,index.select(plain,pts).selected);
  const b=ref.render(plain,pts).preview;
  expect(a.pixels.every((v,i)=>v===b.pixels[i])).toBe(true);
 }
});
it('retains a 4000 square reversible pair far beyond 32 MiB as two shared solids plus clipped edges',()=>{
 const a=new Uint8Array(4000*4000*4);
 const pair=paintRuns(a,4000,4000,Uint32Array.of(0,0,4000,4000,255),plain,false)!;
 expect(pair.blocks.length).toBe(256);expect(pair.changed?.length).toBe(1024);
 const bytes=new Set([...pair.previous,...pair.next].map(t=>t.pixels.buffer));
 expect(bytes.size).toBeLessThan(70);
 expect(pair.next.every(t=>t.pixels[3]===255)&&pair.previous.every(t=>!t.pixels[3])).toBe(true);
});

import {joinSource,splitSource,recordBoundary} from './sourceBlocks';
it('sends clipped blocks including full erasure and invalidates global background on corner change',()=>{
 const a=scene(),parts=splitSource(a,W,H)!,base=joinSource(parts,W,H);
 expect(base.every((v,i)=>v===a[i])).toBe(true);
 const index=new LineIndex(W,H);
 index.update(base,15,0,undefined,new Set(parts.map(p=>p.id)));check(index,a);
 for(let y=256;y<H;y++)a.fill(0,(y*W+512)*4,(y+1)*W*4);
 const diff=splitSource(a,W,H,[5])!;
 expect(diff.length).toBe(1);joinSource(diff,W,H,base);index.update(base,15,0,[5]);check(index,a);
 expect(base.every((v,i)=>v===a[i])).toBe(true);
});
it('paints only the traced shape inside a larger enclosed area in both fill paths',()=>{
 const a=scene(),index=new LineIndex(W,H);index.update(a,15,0);
 const graph=buildRegions(a,W,H,15,0,[]);
 const pts=[{x:80,y:80},{x:170,y:80},{x:170,y:160},{x:80,y:160},{x:80,y:95}];
 const s={...plain,method:'lasso-closed' as const,emptyLoopAsShape:true,underpaint:true};
 const expected=fillMask(a,W,H,s,pts,graph,null);
 const result=expandMask(coverage(index,index.select(s,pts),s,null,a),W,H);
 expect(result.alpha[110*W+100]).toBe(255);
 expect(result.alpha[110*W+200]).toBe(0);
 expect(result.alpha.every((v,i)=>v===expected.alpha[i])).toBe(true);
});
it('uses both lobes independently when only one surrounds ink',()=>{
 const src=new Uint8Array(100*100*4);
 const pts=[{x:5,y:5},{x:95,y:95},{x:95,y:5},{x:5,y:95},{x:5,y:5}];
 const index=new LineIndex(100,100);
 for(let x=12;x<=26;x++)for(let y=42;y<=58;y++)if(x===12||x===26||y===42||y===58)src[4*(100*y+x)+3]=255;
 index.update(src,15,0);
 const s={...plain,method:'lasso-closed' as const,emptyLoopAsShape:true};
 const a=expandMask(coverage(index,index.select(s,pts),s,null,null),100,100);
 const b=fillMask(src,100,100,s,pts,buildRegions(src,100,100,15,0,[]),null);
 for(const {alpha} of [a,b])expect([alpha[5020],alpha[5032],alpha[5080],alpha[2050]]).toEqual([255,0,255,0]);
});

it('invalidates a remote automatic bridge after a cut and a repair',()=>{
 const w=165,h=160,data=new Uint8Array(w*h*4),index=new LineIndex(w,h,32);
 for(let y=16;y<=140;y++)for(let x=16;x<=148;x++)
  if(x===16||x===148||y===140||y===16&&Math.abs(x-80)>2)data[(y*w+x)*4+3]=255;
 index.update(data,15,6,undefined,undefined,true);
 expect(index.at(80,16)).toBeUndefined();
 for(const alpha of [0,255]){
  for(let x=72;x<=88;x++)data[(140*w+x)*4+3]=alpha;
  expect(index.update(data,15,6,[4*index.columns+2],undefined,true)).toBe(2);
  const ref=buildRegions(data,w,h,15,6,[],true,true);
  expect(ref.labels.every((v,i)=>v===(index.at(i%w,Math.floor(i/w))?.id??0))).toBe(true);
  expect(index.at(80,80)?.outside).toBe(!alpha);
 }
});

it('sends only changed boundary blocks, including deleted ink and new centre markers',()=>{
 const prior=new Uint8Array(W*H*4),edge=prior.length-1;
 prior[edge]=255;prior[3]=255;prior[4*257+3]=255;
 recordBoundary(prior,W,H,new Set([0,1,5]));
 const current=prior.slice();current[0]=173;current[edge]=0;
 const dirty=recordBoundary(current,W,H,new Set([0,1]),prior);
 expect(dirty).toEqual([0,5]);
 const base=joinSource(splitSource(prior,W,H)!,W,H);
 const patched=joinSource(splitSource(current,W,H,dirty)!,W,H,base);
 expect(patched.every((v,i)=>v===current[i])).toBe(true);
 expect(recordBoundary(current.slice(),W,H,new Set([0,1]),current)).toEqual([]);
});

it('collapses complete underpaint coverage only after all islands are selected',()=>{
 const data=scene(),index=new LineIndex(W,H);
 for(let y=4;y<H-3;y++)data[(y*W+256)*4]=PATH_MARK;
 index.update(data,15,0);
 const selected=new Set(index.regions),s={...plain,closedOnly:false,underpaint:true};
 const choice={selected,partial:undefined};
 const explicit=expandMask(index.underpaint(selected,rectangles(selected)),W,H);
 const all=coverage(index,choice,s,null,data);
 expect(all).toEqual(Uint32Array.of(0,0,W,H,255));
 expect(explicit.alpha.every(v=>v===255)).toBe(true);
 const selection={width:W,height:H,alpha:Uint8Array.from(explicit.alpha,(_,i)=>i%256)};
 const clipped=expandMask(coverage(index,choice,s,selection,data),W,H);
 expect(clipped.alpha.every((v,i)=>v===selection.alpha[i])).toBe(true);
 const partial=Uint32Array.of(8,8,1,1,255);
 expect(coverage(index,{selected,partial,shape:true},s,null,data)).toEqual(partial);
 selected.delete(index.at(10,10)!);
 expect(expandMask(coverage(index,choice,s,null,data),W,H).alpha[10*W+10]).toBe(0);
});

it('projects the final display colour in one pass with both original opacity roundings',()=>{
 const source=scene();
 const ctx={source,target:source,width:W,height:H,selection:null,alphaLocked:false,asSelection:false,displayColor:true};
 const preview=new RunPreview(ctx);
 const raw=new RunPreview({...ctx,displayColor:false});
 const spans=Uint32Array.of(0,0,111,H,255,112,3,42,98,128,242,18,3,11,1,250,20,256,41,37);
 for(const erase of [false,true])for(const opacity of [0,.12,.495,1]){
  const s={...plain,erase,opacity,color:'#144966'};
  const expected=raw.render(s,new Set(),spans).pixels;
  if(!erase)for(let i=0;i<expected.length;i+=4){
   expected[i]=20;expected[i+1]=73;expected[i+2]=102;expected[i+3]=Math.round(expected[i+3]!*255/112);
  }
  const actual=preview.render(s,new Set(),spans).pixels;
  expect(actual.every((v,i)=>v===expected[i])).toBe(true);
 }
});
