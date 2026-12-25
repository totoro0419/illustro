import {expect,it} from 'vitest';
import {createStrokeInput} from '@illustro/brush-rt';
import {wetPresets} from './presets';
import {trialRaster,trialBase,type TrialJob} from './sample';
import {WetPath} from './dynamics';
import {WetRaster} from './raster';

for(const name of ['透明水彩','油彩筆','混色筆'])it(name+' uses the same contacts and paint as the live path',()=>{
 const settings={...wetPresets.find(b=>b.name===name)!.settings,color:[32,56,118]};
 const area={x:0,y:0,width:152,height:60};
 for(const pointerType of ['pen','touch']){
  const path=Array.from({length:14},(_,i)=>({x:8+i*10,y:26+11*Math.sin(i*.55),pressure:i/16+.1,pointerType,t:3*i+i*i}));
  const job:TrialJob={...area,path,settings,input:{stabilization:.4,midpoint:.56,speed:true},zoom:1};
  const pixels=trialBase(area.width,area.height,settings);
  const shown=trialRaster(job,pixels.slice());
  const filter=createStrokeInput(1,.4,.56,pointerType==='touch');
  const raw=path.flatMap(({pressure,...p})=>filter(pointerType==='pen'?{...p,pressure}:p));
  const live=new WetRaster(settings,false,area,area.width),stroke=new WetPath(settings);
  live.add({key:0,input:{destination:{area,pixels},selection:null,reference:null}});
  for(const batch of stroke.batches(raw,true))for(const dab of batch.dabs)live.stamp(dab);
  const reference=live.patches()[0]!.pixels;
  expect(shown.some((v,i)=>v!==pixels[i])).toBe(true);
  expect(shown.every((v,i)=>v===reference[i])).toBe(true);
 }
});
