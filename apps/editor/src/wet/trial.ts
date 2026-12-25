import {paintWet,needsSource,type WetSettings} from './paint';
import {strokeSample} from '../ui/strokeSample';

export function wetTrial(read:()=>WetSettings){
  let base:WetSettings|undefined;
  const sample=strokeSample('混色の試し描き',(canvas,path,before)=>{
    const current=read();base??=structuredClone(current);
    const changed=JSON.stringify(current)!==JSON.stringify(base);
    const settings=before&&changed?base:current;
    if(needsSource(settings.mode))return {changed:false,scale:1};
    const {width,height}=canvas,area={x:0,y:0,width,height},pixels=new Uint8ClampedArray(width*height*4);
    const points=path.length?path:Array.from({length:50},(_,i)=>({x:width*(.06+.88*i/49),y:height*(.5-.19*Math.sin(i*.125)),pressure:.5+.48*Math.sin(i*.063),t:6*i}));
    if(settings.mode==='blur'||settings.mode==='smudge'||!settings.pigment){
      for(let i=0;i<width*height;i++){
        const d=Math.hypot((i%width-width*.3)/(height*.62),(Math.floor(i/width)-height*.45)/(height*.25));
        if(d<1)pixels.set([42,48,60,Math.round(230*Math.min(1,6*(1-d)))],4*i);
      }
    }
    const size=Math.min(height*.66,settings.size);
    const out=paintWet({destination:{area,pixels},points,offset:{x:0,y:0},selection:null,reference:null,alphaLocked:false,settings:{...settings,size}});
    const ctx=canvas.getContext('2d')!,image=ctx.createImageData(width,height);image.data.set(out.pixels);ctx.putImageData(image,0,0);
    return {changed,scale:size/settings.size};
  });
  return {...sample,baseline(){base=structuredClone(read());sample.reset();}};
}
