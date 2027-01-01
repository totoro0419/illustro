import {it,expect} from 'vitest';
import {buildRegions,type FillSettings} from './pixels';
import {LineIndex,PATH_MARK} from './lineIndex';
import {coverage,expandMask} from './coverage';

const w=128,h=128;
function image(){
 const src=new Uint8Array(w*h*4);
 function line(x:number,y:number,X:number,Y:number,r=0,tracked=false){
  const n=Math.max(Math.abs(X-x),Math.abs(Y-y),1);
  for(let t=0;t<=n;t++){
   const u=Math.round(x+(X-x)*t/n),v=Math.round(y+(Y-y)*t/n);
   for(let a=-r;a<=r;a++)for(let b=-r;b<=r;b++)if(a*a+b*b<=r*r)src[4*((v+a)*w+u+b)+3]=255;
   if(tracked)src[4*(v*w+u)]=PATH_MARK;
  }
 }
 return {line,src,graph:(gap=8)=>buildRegions(src,w,h,15,gap,[],false,true)};
}
for(const width of [1,3,7])for(const space of [2,6])it('seals '+space+'px across '+width+'px ink',()=>{
 const {src,graph}=image();
 for(let y=10;y<86;y++)for(let x=10;x<86;x++)
  if(x<10+width||x>=86-width||y>=86-width||y<10+width&&Math.abs(x-47.5)>space/2)src[4*(w*y+x)+3]=255;
 const inside=48*w+48;
 expect(graph(0).labels[inside]).toBe(1);
 expect(graph(space-1).labels[inside]).toBe(1);
 expect(graph(space).labels[inside]).not.toBe(1);
});
for(const tracked of [true,false])it('preserves the point beyond converging ends, paths='+tracked,()=>{
 const {line,src,graph}=image();
 line(34,12,60,90,1,tracked);line(94,12,68,90,1,tracked);line(34,12,94,12,1,tracked);
 const original=src.slice(),g=graph();
 expect(g.labels[95*w+64]).toBe(g.labels[40*w+64]);
 expect(g.labels[40*w+64]).not.toBe(1);
 expect(g.labels[118*w+64]).toBe(1);
 const index=new LineIndex(w,h);index.update(src,15,8,undefined,undefined,true);
 for(const mode of ['tap','cross','loop']){
  const s:FillSettings={method:mode==='loop'?'lasso-closed':'line',gap:8,autoGap:true,underpaint:true,tolerance:15,opacity:1,color:'#123456',erase:false,contiguous:true,closedOnly:mode!=='tap'};
  const pts=mode==='loop'?[{x:4,y:4},{x:120,y:4},{x:120,y:120},{x:4,y:120}]:mode==='tap'?[{x:64,y:50}]:[{x:50,y:30},{x:66,y:30}];
  const mask=expandMask(coverage(index,index.select(s,pts),s,null,null),w,h);
  expect(mask.alpha[95*w+64]).toBe(255);expect(mask.alpha[115*w+64]).toBe(0);
 }
 expect(src).toEqual(original);
});
it('can close two breaks together without joining unrelated ends',()=>{
 const {line,graph}=image();
 line(20,20,60,20,2);line(70,20,100,20,2);line(100,20,100,100,2);
 line(100,100,70,100,2);line(60,100,20,100,2);line(20,100,20,20,2);
 line(20,110,60,110,1);line(67,110,100,110,1);
 const g=graph();
 expect(g.labels[50*w+50]).not.toBe(1);
 expect(g.bridges[110*w+63]).toBe(0);
});
it('closes against a stroke interior but leaves a parallel channel open',()=>{
 const {line,graph}=image();
 line(10,20,110,20);line(25,20,25,90);line(25,90,75,90);line(75,90,75,26);
 line(98,40,98,100);line(105,40,105,100);line(98,40,105,40);
 const g=graph();
 expect(g.labels[50*w+50]).not.toBe(1);expect(g.labels[60*w+101]).toBe(1);
});

for(const tracked of [true,false])for(const space of [1,2,3,4,5])it('closes T gap '+space+' tracked='+tracked,()=>{
 const {line,graph}=image();
 line(10,20,110,20,0,tracked);line(25,20,25,90,0,tracked);
 line(25,90,75,90,0,tracked);line(75,90,75,21+space,0,tracked);
 expect(graph(0).labels[50*w+50]).toBe(1);
 expect(graph().labels[50*w+50]).not.toBe(1);
});
for(const tracked of [true,false])it('closes an oblique near miss on a sloping edge '+tracked,()=>{
 const {line,graph}=image();
 line(18,45,110,22,0,tracked);line(25,42,25,100,0,tracked);
 line(25,100,65,90,0,tracked);line(65,90,83,46,0,tracked);line(83,46,86,30,0,tracked);
 expect(graph(0).labels[60*w+45]).toBe(1);
 expect(graph().labels[60*w+45]).not.toBe(1);
});
it('leaves a one-pixel parallel slot open',()=>{
 const {line,graph}=image();
 line(40,30,40,100,0,true);line(42,30,42,100,0,true);line(40,30,42,30,0,true);
 expect(graph().labels[60*w+41]).toBe(1);
});

it('keeps a branch parallel to a long wall from pinching off a channel',()=>{
 const {line,graph}=image();
 line(24,12,24,110,0,true);line(24,100,27,100,0,true);line(27,100,27,32,0,true);
 expect(graph().labels[60*w+25]).toBe(1);
});
it('retains a converging point beyond the ordinary tip distance',()=>{
 const {line,graph}=image();
 line(27,12,58,90,0,true);line(101,12,70,90,0,true);line(27,12,101,12,0,true);
 expect(graph().labels[96*w+64]).not.toBe(1);
});
it('preserves a broad intentional opening between facing ends',()=>{
 const {line,graph}=image();
 line(15,20,55,20,0,true);line(68,20,100,20,0,true);line(15,20,15,90,0,true);
 line(100,20,100,90,0,true);line(15,90,100,90,0,true);
 expect(graph().labels[60*w+50]).toBe(1);
});

for(const tracked of [true,false])it('closes the outer loop alone with crossed loose ends '+tracked,()=>{
 const {line,graph}=image();
 const stroke=(points:number[][])=>{
  for(let i=1;i<points.length;i++){
   const a=points[i-1]!,b=points[i]!;
   line(a[0]!,a[1]!,b[0]!,b[1]!,0,tracked);
  }
 };
 stroke([[34,99],[20,94],[14,80],[16,47],[31,20],[65,8],[90,12],[108,31],[105,51],[92,66],[70,78],[51,84],[36,86]]);
 stroke([[24,89],[20,100],[24,112],[41,111],[55,104],[66,91],[70,80]]);
 const g=graph();
 expect(graph(0).labels[50*w+50]).toBe(1);
 expect(g.labels[50*w+50]).not.toBe(1);
 expect(g.labels[50*w+50]).toBe(g.labels[98*w+40]);
 expect(g.labels[112*w+90]).toBe(1);
});

for(const tracked of [true,false])it('closes the outer loop with a second nearby gap '+tracked,()=>{
 const {line,graph}=image();
 const stroke=(points:number[][])=>{
  for(let i=1;i<points.length;i++){
   const a=points[i-1]!,b=points[i]!;
   line(a[0]!,a[1]!,b[0]!,b[1]!,0,tracked);
  }
 };
 stroke([[34,99],[20,94],[14,80],[16,47],[31,20],[65,8],[90,12],[108,31],[105,51],[92,66],[70,78],[51,84],[29,86]]);
 stroke([[24,89],[20,100],[24,112],[41,111],[55,104],[66,91],[70,80]]);
 const g=graph();
 expect(graph(0).labels[50*w+50]).toBe(1);
 expect(g.labels[50*w+50]).not.toBe(1);
 expect(g.labels[98*w+40]).not.toBe(1);
 expect(g.labels[112*w+90]).toBe(1);
});

it('includes new bridges in originally empty tiles after adaptive gap ranking',()=>{
 const {line,src}=image();
 line(20,20,55,20);line(64,20,110,20);line(110,20,110,85);line(110,85,20,85);line(20,85,20,20);
 const occupied=new Set<number>();
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(src[(y*w+x)*4+3])occupied.add((y>>3)*16+(x>>3));
 expect(occupied.has(2*16+7)).toBe(false);
 const full=new LineIndex(w,h,8),sparse=new LineIndex(w,h,8);
 full.update(src,15,8,undefined,undefined,true);
 sparse.update(src,15,8,undefined,occupied,true);
 expect(full.at(58,20)).toBeUndefined();
 expect(sparse.at(58,50)?.outside).toBe(false);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)
  if(full.at(x,y)?.id!==sparse.at(x,y)?.id)throw Error('mismatch at '+x+','+y);
});
