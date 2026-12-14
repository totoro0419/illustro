import {CanonicalBuilder,cpuReference,validateRecord} from '../../packages/brush-rt/dist/rt/model.mjs';
import {referenceBrushes} from '../../packages/brush-rt/dist/rt/foundation.mjs';
import {FreehandPath} from '../../packages/brush-rt/dist/rt/freehand.mjs';
import {createCanvas,ImageData} from '@napi-rs/canvas';
import {writeFileSync} from 'node:fs';
const canvas=createCanvas(480,240),ctx=canvas.getContext('2d');
ctx.fillStyle='white';ctx.fillRect(0,0,480,240);
for(const modern of [false,true]){
 const p=structuredClone(referenceBrushes[4]);p.size=26;
 if(!modern){
   p.resources={};
   Object.assign(p.texture.paper,{kind:'noise',resource:null,strength:.9,scale:1.6,aa:false});
 }
 const times=[];
 for(let j=0;j<3;j++){
  const start=performance.now();
  let base=new Uint8ClampedArray(480*120*4);
  for(const [y,pressure] of [[20,.23],[50,.6],[85,.95],[96,.6]]){
   const b=new CanonicalBuilder(p,[5,7]);
   for(let i=0;i<45;i++)b.accept({x:18+10*i,y:y+Math.sin(i*.17)*5,pressure,pointerType:'pen',t:i*7});
   b.finish();const r=b.record();validateRecord(r);base=cpuReference(r,480,120,base);
  }
  times.push(performance.now()-start);
  for(let i=0;i<base.length;i+=4){
   const a=base[i+3]/255;
   for(let k=0;k<3;k++)base[i+k]=base[i+k]*a+255*(1-a);
   base[i+3]=255;
  }
  ctx.putImageData(new ImageData(base,480,120),0,modern?120:0);
 }
 console.log({modern,times});
 for(const dt of [8,40,80]){
  const path=new FreehandPath(1,1,0,'reduce',true,modern);
  let prev,error=0,lag=0;
  for(let i=0;i<160;i++){
   const pt={x:i*.6,y:1.5*Math.sin(i*1.3),t:i*dt},out=path.position(pt,prev);
   error+=out.y**2;lag=Math.max(lag,Math.abs(pt.x-out.x));prev=pt;
  }
  console.log({dt,rms:Math.sqrt(error/160),lag});
 }
}
writeFileSync('docs/action-workspace/stage8-engine/pencil.png',canvas.toBuffer('image/png'));
