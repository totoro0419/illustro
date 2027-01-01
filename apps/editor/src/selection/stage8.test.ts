import {it,expect} from 'vitest';
import {heldEllipse} from './heldEllipse';
import {snapMagneticPoint} from './magnetic';
import {buildRegions,fillMask,fillBoundaries,type FillSettings} from '../fill/pixels';
import {ExactColorFillPreview} from '../fill/liveExactPreview';
import {gaussianRows} from '../effects/gaussian';
it('fits a complete oval but refuses open arcs and square corners',()=>{
 const pts=Array.from({length:49},(_,i)=>({x:40+32*Math.cos(i*Math.PI/24),y:20+12*Math.sin(i*Math.PI/24)}));
 expect(heldEllipse(pts,1)).toEqual([{x:8,y:8},{x:72,y:32}]);
 expect(heldEllipse(pts.slice(0,30),1)).toBeNull();
 expect(heldEllipse([...pts,{x:8,y:8}],1)).toBeNull();
});
it('snaps to a white contour on transparent paper even with a second nearby line',()=>{
 const src=new Uint8Array(32*32*4);
 for(let y=0;y<32;y++)for(const x of [10,17])src.fill(255,(32*y+x)*4,(32*y+x+1)*4);
 expect(snapMagneticPoint(src,32,32,{x:12,y:10},{x:11.5,y:9}).x).toBe(11.5);
});
it('closes offset facing tips and rejects parallel strokes',()=>{
 const src=new Uint8Array(24*24*4);
 for(let x=2;x<=8;x++)src[(10*24+x)*4+3]=255;
 for(let x=11;x<20;x++)src[(11*24+x)*4+3]=255;
 expect(fillBoundaries(src,24,24,10,3).bridges.some(Boolean)).toBe(true);
 src.fill(0);
 for(let x=2;x<20;x++)for(const y of [9,12])src[(y*24+x)*4+3]=255;
 expect(fillBoundaries(src,24,24,10,3).bridges.some(Boolean)).toBe(false);
});
it('excludes background and ink from two enclosed transparent areas and preview',()=>{
 const src=new Uint8Array(32*32*4);
 for(const a of [3,18])for(let x=a;x<=a+10;x++)for(let y=4;y<=22;y++)
  if(x===a||x===a+10||y===4||y===22)src[(y*32+x)*4+3]=140;
 const graph=buildRegions(src,32,32,15,0,[],true);
 const preview=new ExactColorFillPreview({source:src,width:32,height:32,selection:null,target:src,alphaLocked:false,asSelection:false});
 for(const method of ['line','lasso-closed'] as const){
  const opts:FillSettings={method,tolerance:15,gap:0,opacity:1,color:'#123456',erase:false,contiguous:true,closedOnly:true};
  const pts=method==='line'?[{x:1,y:12},{x:30,y:12}]:[{x:0,y:0},{x:31,y:0},{x:31,y:30},{x:0,y:30}];
  const m=fillMask(src,32,32,opts,pts,graph,null);
  expect([1,3,8,15,22,30].map(x=>m.alpha[32*12+x])).toEqual([0,0,255,0,255,0]);
  expect(preview.render(opts,pts).mask.alpha).toEqual(m.alpha);
 }
});
it('Gaussian ring matches independent 2-pass clamped RGBA, including radii larger than image',()=>{
 const w=21,h=12,src=Uint8ClampedArray.from({length:w*h*4},(_,i)=>i*73%256);
 for(const r of [1,4,64]){
  const weights=Array.from({length:2*r+1},(_,k)=>Math.exp(-.5*((k-r)/(r/3))**2));
  let img=src;
  for(const vertical of [false,true]){
   const out=new Uint8ClampedArray(src.length);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const sum=[0,0,0,0],i=(y*w+x)*4;
    weights.forEach((v,k)=>{
     const j=4*(vertical?Math.max(0,Math.min(h-1,y+k-r))*w+x:y*w+Math.max(0,Math.min(w-1,x+k-r)));
     const a=img[j+3]!*v;
     for(let c=0;c<3;c++)sum[c]=sum[c]!+img[j+c]!*a;
     sum[3]=sum[3]!+a;
    });
    out[i+3]=sum[3]!/weights.reduce((a,b)=>a+b,0);
    if(out[i+3])for(let c=0;c<3;c++)out[i+c]=sum[c]!/sum[3]!;
   }
   img=out;
  }
  expect(gaussianRows(src,w,h,r)).toEqual(img);
 }
});
