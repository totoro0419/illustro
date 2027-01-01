import {expect,it} from 'vitest';
import {blendArtworkPixel} from '@illustro/brush-rt';
import {LAYER_BLEND_MODES,type LayerBlendMode} from '@illustro/core';

const back=[44,181,227],front=[191,33,84];
function mix(mode:LayerBlendMode,b:number,s:number,space:'encoded'|'linear'='encoded',x=7){
  const pixel=new Uint8ClampedArray([...back,b]);
  blendArtworkPixel(pixel,0,new Uint8Array([...front,s]),s/255,{mode,space,seed:2743},x,19);
  return [...pixel];
}

it('all 25 modes ignore hidden colors at zero coverage in both color spaces',()=>{
  expect(LAYER_BLEND_MODES).toHaveLength(25);
  for(const mode of LAYER_BLEND_MODES)for(const space of ['encoded','linear'] as const){
    expect(mix(mode,172,0,space),mode).toEqual([...back,172]);
    expect(mix(mode,0,255,space),mode).toEqual([...front,255]);
    if(mode!=='dissolve')expect(mix(mode,0,127,space),mode).toEqual([...front,127]);
  }
});

it('separates the overlap from the two uncovered colors on translucent layers',()=>{
  for(const mode of LAYER_BLEND_MODES){
    if(mode==='dissolve')continue;
    const opaque=mix(mode,255,255);
    for(const [b,s] of [[1,1],[64,127],[192,192],[254,96]] as const){
      const pixel=mix(mode,b,s);
      const overlap=b*s/255,covered=b+s-overlap;
      expect(pixel[3]).toBe(Math.round(covered));
      for(let c=0;c<3;c++){
        const expected=mode==='linear-dodge'
          ?Math.min(255,(b*back[c]!+s*front[c]!)/covered)
          :(overlap*opaque[c]!+(b-overlap)*back[c]!+(s-overlap)*front[c]!)/covered;
        // The opaque comparison already rounded the overlap to one byte.
        expect(Math.abs(pixel[c]!-Math.round(expected)),mode).toBeLessThanOrEqual(1);
      }
    }
  }
});

it('dissolve repeats its coverage at a fixed document position without tinting either layer',()=>{
  const row=()=>Array.from({length:64},(_,x)=>mix('dissolve',152,127,'encoded',x));
  const pixels=row();
  expect(pixels).toEqual(row());
  expect(new Set(pixels.map(p=>p.join()))).toEqual(new Set([[...front,255].join(),[...back,152].join()]));
});

it('measures a tone on visible backdrop only and applies the effect before measuring source tone',()=>{
  const input=Uint8Array.of(191,33,84,255);
  for(const mode of LAYER_BLEND_MODES){
    const tone={channel:'red' as const,darkStart:0,darkEnd:0,lightStart:.3,lightEnd:.3};
    const effect={brightness:0,contrast:1,saturation:1,invert:true,mask:null,enabled:true};
    const blend={mode,seed:4,space:'encoded' as const,effect};
    const pixel=new Uint8ClampedArray([...back,0]);
    blendArtworkPixel(pixel,0,input,1,{...blend,tone:{...tone,source:'backdrop'}},0,0);
    expect([...pixel]).toEqual([...back,0]);
    blendArtworkPixel(pixel,0,input,1,{...blend,tone:{...tone,source:'self'}},0,0,0);
    expect([...pixel]).toEqual([...back,0]);
    blendArtworkPixel(pixel,0,input,1,{...blend,tone:{...tone,source:'self'}},0,0,1);
    expect([...pixel]).toEqual([64,222,171,255]);
  }
});
