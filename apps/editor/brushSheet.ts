import {createCanvas,ImageData} from '@napi-rs/canvas';
import {referenceBrushes,CanonicalBuilder,cpuReference} from '@illustro/brush-rt';
import {standardBrushes} from './src/brushStarterPresets';
import {wetPresets,wetPixels} from './src/wet/presets';

// Render once at publication, using the same recorded commands as the editor.
export function brushSheet(){
 const width=232,height=72,ids:string[]=[];
 const canvas=createCanvas(width*10,height*15),ctx=canvas.getContext('2d');
 function add(id:string,rgba:Uint8ClampedArray){
   if(ids.includes(id)||ids.length>=150||!rgba.some((v,i)=>i%4===3&&v))throw Error('Invalid preview '+id);
   ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba),width,height),ids.length%10*width,Math.floor(ids.length/10)*height);
   ids.push(id);
 }
 for(const p of standardBrushes(referenceBrushes)){
   const size=Math.max(4,Math.min(p.size*1.6,41));
   const builder=new CanonicalBuilder({...p,size,color:[.15,.18,.26]},[371,552],0,{forceFadeGeometry:'adaptive-v1',studioInput:true,freehandStabilizationScale:1,strongFreehand:true,distanceCorrection:true,stabilizationGeometry:'freehand-v2'});
   for(let i=0;i<=46;i++){
     const k=i/46;
     builder.accept({x:15+202*k,y:36+12*Math.sin(k*Math.PI*2),t:i*6,pressure:.2+.73*Math.sin(k*Math.PI),pointerType:'pen'});
   }
   builder.finish();
   const base=p.blend==="erase"?new Uint8ClampedArray(width*height*4):undefined;
   if(base)for(let i=0;i<base.length;i+=4)base.set([50,60,78,255],i);
   const pixels=cpuReference(builder.record(),width,height,base);
   add(p.id,new Uint8ClampedArray(pixels));
 }
 for(const w of wetPresets)add(w.id,wetPixels(w.id,width,height));
 return {ids,bytes:canvas.toBuffer('image/webp',92)};
}
