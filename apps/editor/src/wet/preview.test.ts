import {expect,it} from 'vitest';
import {wetPresets} from './presets';
import {WetRaster} from './raster';
import {WetPath} from './dynamics';

it('keeps thick live marks and the final raster identical across intermediate frames',()=>{
 const area={x:0,y:0,width:384,height:288};
 for(const id of ['wet-01','wet-08','wet-14','wet-21','wet-24','wet-26','wet-28']){
  const s={...wetPresets.find(p=>p.id===id)!.settings,size:192,color:[10,30,70]};
  const source=new Uint8ClampedArray(area.width*area.height*4);
  if(id!=='wet-01'&&id!=='wet-08'){
   for(let i=0;i<source.length;i+=4){source[i]=189;source[i+3]=(i>>2)%192;}
  }
  const out=source.slice(),preview=WetRaster.preview(s,false,area,out,source,null,false);
  const r=new WetRaster(s,false,area,area.width);
  r.add({key:0,input:{destination:{area,pixels:source},selection:null,reference:null}});
  const points=[{x:115,y:144,pressure:1},{x:273,y:144,pressure:1}];
  for(const batch of new WetPath(s).batches(points,true)){
   for(const dab of batch.dabs){preview.stamp(dab);r.stamp(dab);}
   preview.pixels(); // Never mix the display-only edge back into pigment.
  }
  const exact=r.patches()[0]!.pixels,shown=preview.pixels();
  expect(shown.every((v,i)=>v===exact[i]),id).toBe(true);
 }
});
