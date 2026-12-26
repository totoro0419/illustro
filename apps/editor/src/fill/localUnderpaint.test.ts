import {it,expect} from 'vitest';
import {LineIndex,PATH_MARK} from './lineIndex';
import {expandMask} from './coverage';
import {localUnderpaint} from './localUnderpaint';
import {buildRegions} from './pixels';

// Slow independent reference. Resolve ties against an immutable snapshot of
// each wave, without tiles or local inference. The image is deliberately small.
function reference(index:LineIndex,data:Uint8Array){
 const {width:w,height:h}=index;
 let owner=Uint32Array.from({length:w*h},(_,i)=>index.at(i%w,Math.floor(i/w))?.id??0);
 for(const defer of [true,false]){
  let changed=true;
  while(changed){
   changed=false;
   const prior=owner;owner=owner.slice();
   for(let p=0;p<owner.length;p++){
    if(prior[p]||defer&&data[p*4]===PATH_MARK)continue;
    const x=p%w,id=(x&&prior[p-1])||(x+1<w&&prior[p+1])||prior[p-w]||prior[p+w];
    if(id){owner[p]=id;changed=true;}
   }
  }
 }
 return owner;
}
function compare(data:Uint8Array,w:number,h:number,side:number){
 const index=new LineIndex(w,h,side);
 index.update(data,15,0);
 const expected=reference(index,data);
 const wall=Uint8Array.from(expected,(_,i)=>+!index.at(i%w,Math.floor(i/w)));
 let local=0;
 for(const island of index.regions){
  const runs=localUnderpaint(index,island,data);
  if(!runs)continue;
  local++;
  const mask=expandMask(runs,w,h);
  for(let i=0;i<expected.length;i++){
   const yes=expected[i]===island.id&&!!wall[i];
   if(!!mask.alpha[i]!==yes)throw Error('local assignment differs at '+i);
  }
 }
 // Force a full assignment in addition to verifying every certifiable crop.
 index.underpaint(new Set(index.regions),new Uint32Array());
 const combined=new Uint32Array(w*h);
 for(const island of index.regions){
  const runs=index.underpaint(new Set([island]),new Uint32Array());
  for(let i=0;i<runs.length;i+=5){
   const start=runs[i+1]!*w+runs[i]!;
   for(let q=start;q<start+runs[i+2]!;q++){
    if(combined[q]||!wall[q])throw Error('overlap or painted interior');
    combined[q]=island.id;
   }
  }
 }
 for(let i=0;i<expected.length;i++)if(wall[i]&&combined[i]!==expected[i])throw Error('assignment differs at '+i);
 return local;
}
it('matches simultaneous growth including centre lines at seams and partial edge tiles',()=>{
 const w=113,h=97;
 let state=731,local=0;
 const random=()=>((state=Math.imul(16807,state)>>>0)>>>8)%100;
 for(let n=0;n<8;n++){
  const a=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const p=y*w+x;
   if((x+n)%24<5||(y+n)%21<4||random()<9)a[4*p+3]=255;
   if(a[4*p+3]&&(x%24===2||y%21===2||random()<8))a[4*p]=PATH_MARK;
  }
  local+=compare(a,w,h,[8,13,16,31][n%4]!);
 }
 expect(local).toBeGreaterThan(20);
});
it('falls back if ownership can leave the crop through a very wide brush',()=>{
 const w=124,h=122,a=new Uint8Array(w*h*4);
 for(let y=28;y<96;y++)for(let x=28;x<96;x++)if(x<57||x>=67||y<57||y>=67)a[(y*w+x)*4+3]=255;
 const index=new LineIndex(w,h,8);index.update(a,15,0);
 expect(localUnderpaint(index,index.at(61,61)!,a)).toBeUndefined();
 compare(a,w,h,8);
});
it('distinguishes a transparent frame touching four corners from an opaque paper background',()=>{
 const w=88,h=72,index=new LineIndex(w,h,16);
 for(const paper of [false,true]){
  const a=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4;
   const wall=x===43||(!paper&&(!x||!y||x===w-1||y===h-1));
   if(wall)a[i+3]=255;else if(paper)a.fill(255,i,i+4);
  }
  index.update(a,15,8,undefined,undefined,true);
  expect(index.at(42,31)).not.toBe(index.at(44,31));
  expect(index.at(43,31)).toBeUndefined();
  expect(index.at(42,31)?.outside).toBe(paper);
 }
});
it('keeps thin parallel stair steps open while joining a short end to an aligned corner',()=>{
 const w=94,h=83,a=new Uint8Array(w*h*4);
 const ink=(x:number,y:number)=>{a[4*(y*w+x)+3]=255;};
 for(let x=7;x<=78;x++){
  ink(x,8+Math.floor(x/6));ink(x,12+Math.floor(x/6));
  ink(x,30);ink(x,76);
 }
 for(let y=30;y<=76;y++){ink(7,y);if(y>=36)ink(78,y);}
 const result=buildRegions(a,w,h,15,8,[],false,true);
 expect(result.external[result.labels[14*w+28]!]).toBe(1);
 expect(result.external[result.labels[58*w+28]!]).toBe(0);
 expect(result.candidates.every(c=>c.from.y>=30)).toBe(true);
});
it('keeps high region ids distinct from pending entries across a tile seam',()=>{
 const w=259,a=new Uint8Array(w*w*4);
 for(let p=0;p<w*w;p+=2)a[p*4+3]=130;
 const index=new LineIndex(w,w);
 index.update(a,15,0);
 const region=index.at(255,256)!;
 expect(region.id).toBeGreaterThan(0x8000);
 // The equidistant pixel in the lower-right tile belongs to the left island.
 expect(index.underpaint(new Set([region]),new Uint32Array())).toEqual(Uint32Array.of(256,256,1,1,255));
});
it('keeps transparent cells separate when the frame and rulings align with regular probes',()=>{
 for(const size of [32,64,128,1024])for(const shift of [0,1]){
  const a=new Uint8Array(size*size*4),index=new LineIndex(size,size);
  const ruled=(n:number)=>n===0||n===size-1||n%(size/8)===shift;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(ruled(x)||ruled(y))a[4*(y*size+x)+3]=255;
  index.update(a,15,0);
  expect(index.regions).toHaveLength(64);
  expect(index.at(2,2)).not.toBe(index.at(2+size/8,2));
 }
});
