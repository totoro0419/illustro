// Same two-tree setup as hotpaths.ts. Run independently of browser measurements.
import {it,expect} from 'vitest';
import {writeFileSync} from 'node:fs';
import {applyRasterEffects as next} from './effects/rasterFilters';
import {applyRasterEffects as base} from '../../../old/apps/editor/src/effects/rasterFilters';
import {newEffect,type EffectStep} from './effects/rasterSettings';
it('matches clamped edges, stable ties and disjoint masked stacks',()=>{
  let seed=197,checks=0;
  const times:Record<string,number[][]>={};
  function compare(w:number,h:number,recipe:EffectStep[],selection=false,locked=false,key=''){
    const a=new Uint8Array(w*h*4),mask=selection?new Uint8Array(w*h):null;
    for(let i=0;i<a.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      a[i]=i%4===3&&i%16===3?0:seed>>>24;
    }
    if(mask)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      if(x+y<8||x+y>=w+h-14||Math.abs(x-128)<6&&Math.abs(y-128)<8)mask[y*w+x]=(x*19+y*23)%256;
    }
    const all=key?[[0,1],[1,0],[0,1]]:[[0,1]];
    const pair:number[][]=[[],[]];if(key)times[key]=pair;
    for(const order of all){
      let prev:Uint8ClampedArray|undefined;
      for(const version of order){
        const fn=version?next:base,start=performance.now(),out=fn(a,w,h,recipe,mask,locked);
        if(key)pair[version]!.push(Math.round((performance.now()-start)*10)/10);
        if(prev){expect(Buffer.compare(new Uint8Array(prev.buffer),new Uint8Array(out.buffer))).toBe(0);checks++;}
        prev=out;
      }
    }
  }
  const median=(r:number)=>({...newEffect('median'),values:[r,18,0]});
  for(const [w,h] of [[1,1],[5,2],[3,17],[51,79]])for(const r of [1,2,5]){
    compare(w!,h!,[median(r)]);
    for(const value of [0,r,64])compare(w!,h!,[{...newEffect('glow'),values:[value,0x325476,r%2,66]}]);
    compare(w!,h!,[newEffect('shadow')]);
  }
  const stack=[newEffect('shadow'),newEffect('gaussian'),newEffect('glow'),newEffect('edges'),newEffect('emboss')];
  for(const locked of [false,true]){
    compare(811,793,stack,true,locked);
    compare(811,793,[newEffect('box'),median(1),newEffect('outline')],true,locked);
  }
  compare(4000,4000,[newEffect('shadow')],false,false,'shadow4000');
  compare(4000,4000,[newEffect('gaussian'),newEffect('glow')],true,false,'sparse4000');
  compare(512,512,[median(2)],false,false,'median512');
  writeFileSync('effect-paths.json',JSON.stringify({checks,times},null,2)+'\n');
},300000);
