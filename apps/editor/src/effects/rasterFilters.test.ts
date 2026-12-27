import {describe,expect,it} from 'vitest';
import {applyRasterEffects} from './rasterFilters';
import {newEffect} from './rasterSettings';

describe('raster filters',()=>{
  it('matches the scalar tone blend for all alpha values and both rounding stages',()=>{
    const row=new Uint8Array(256*4);
    for(let a=0;a<256;a++)row.set([a,(a*17)%256,255-a,a],a*4);
    const large=new Uint8Array(row.length*4);
    for(let i=0;i<4;i++)large.set(row,row.length*i);
    for(const blend of ['normal','screen','multiply','difference'] as const){
      for(const locked of [true,false])for(const strength of [37,50,83,100]){
        const step={...newEffect('brightness'),values:[33,-12,0],strength,blend};
        const expected=applyRasterEffects(row,256,1,[step],null,locked);
        const actual=applyRasterEffects(large,256,4,[step],null,locked);
        expect(actual.every((n,i)=>n===expected[i%expected.length])).toBe(true);
      }
    }
  });
  it('removes an isolated dot and leaves a connected one-pixel line',()=>{
    const image=new Uint8Array(7*7*4);
    for(const [x,y] of [[1,1],[2,1],[3,1],[5,5]] as const)image.set([20,40,80,255],(y*7+x)*4);
    const output=applyRasterEffects(image,7,7,[newEffect('median')],null);
    expect([...output.slice((5*7+5)*4,(5*7+6)*4)]).toEqual([0,0,0,0]);
    expect([...output.slice((7+1)*4,(7+4)*4)]).toEqual([20,40,80,255,20,40,80,255,20,40,80,255]);
    expect(image[(5*7+5)*4+3]).toBe(255);
  });
  it('softens the boundary in premultiplied color and keeps an unselected pixel',()=>{
    const image=Uint8Array.of(0,0,0,0,240,0,0,255,0,0,0,0);
    const radius={...newEffect('box'),values:[1,0,0,0]};
    const pixels=applyRasterEffects(image,3,1,[radius],Uint8Array.of(255,255,0));
    expect([...pixels]).toEqual([240,0,0,85,240,0,0,85,0,0,0,0]);
  });
  it('colors the exterior pixels of an outline while preserving the opaque original',()=>{
    const image=new Uint8Array(3*3*4);
    image.set([255,250,240,255],16);
    const step={...newEffect('outline'),values:[1,0x0033ff,0,100]};
    const result=applyRasterEffects(image,3,3,[step],null);
    expect([...result.slice(0,4)]).toEqual([0,51,255,255]);
    expect([...result.slice(16,20)]).toEqual([255,250,240,255]);
  });
  it('applies curves in order and preserves the focus band in lens blur',()=>{
    const pixel=Uint8Array.of(0,0,0,0,64,128,192,255,0,0,0,0);
    const changed=applyRasterEffects(pixel,1,3,[{...newEffect('curves'),values:[0,64,20,128,60,192,160]},newEffect('invert')],null);
    expect([...changed.slice(4,8)]).toEqual([235,195,95,255]);
    const lens=applyRasterEffects(pixel,1,3,[newEffect('lens')],null);
    expect([...lens.slice(4,8)]).toEqual([64,128,192,255]);
  });
  it('keeps the alpha channel when the layer transparency is locked',()=>{
    const image=Uint8Array.of(220,150,80,66,0,0,0,0);
    const pixels=applyRasterEffects(image,2,1,[{...newEffect('invert'),values:[0,1]}],null,true);
    expect(pixels[3]).toBe(66);
    expect([...pixels.subarray(4)]).toEqual([0,0,0,0]);
  });
});

it('restores an arbitrary tone curve and combines each effect with its own persisted mask',async()=>{
  const {selectionAsLayerMask}=await import('../artwork/selectionMask');
  const {readEffectSteps}=await import('./rasterSettings');
  const mask=selectionAsLayerMask({width:2,height:1,alpha:Uint8Array.of(255,0)});
  const curve=[{x:0,y:20},{x:32,y:60},{x:128,y:200},{x:200,y:180},{x:225,y:200},{x:255,y:240}];
  const step={...newEffect('curves'),curve,mask,blend:'multiply' as const};
  const restored=readEffectSteps(JSON.parse(JSON.stringify([step])));
  expect(restored?.[0]?.curve).toEqual(curve);
  const pixels=Uint8Array.of(128,128,128,111,128,128,128,111);
  expect([...applyRasterEffects(pixels,2,1,restored!,null)]).toEqual([100,100,100,111,128,128,128,111]);
  expect(readEffectSteps([{...step,curve:[{x:0,y:0},{x:0,y:100},{x:255,y:255}]}])).toBeNull();
});

describe('FX-125 D-015 connected speck removal',()=>{
  for(const opaque of [false,true]){
    it('removes two compact 4px marks and preserves a 15px mark and connected line on '+(opaque?'white':'transparent')+' background',()=>{
      const w=80,h=70,source=new Uint8Array(w*h*4);
      if(opaque)source.fill(255);
      const dot=(cx:number,cy:number,r:number)=>{
        for(let y=0;y<h;y++)for(let x=0;x<w;x++)if((x+.5-cx)**2+(y+.5-cy)**2<=r*r)
          source.set([20,40,80,255],(y*w+x)*4);
      };
      dot(12,12,2);dot(24,15,2);dot(45,40,7.5);
      for(let x=10;x<25;x++)source.set([20,40,80,255],(55*w+x)*4);
      const step={...newEffect('median'),values:[2,18,1]};
      const out=applyRasterEffects(source,w,h,[step],null);
      const background=opaque?[255,255,255,255]:[0,0,0,0];
      for(const [cx,cy] of [[12,12],[24,15]]){
        for(let y=cy!-3;y<=cy!+3;y++)for(let x=cx!-3;x<=cx!+3;x++)
          expect([...out.slice((y*w+x)*4,(y*w+x)*4+4)]).toEqual(background);
      }
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        if(Math.hypot(x+.5-12,y+.5-12)<=2||Math.hypot(x+.5-24,y+.5-15)<=2)continue;
        const at=(y*w+x)*4;
        if(out[at]!==source[at]||out[at+1]!==source[at+1]||out[at+2]!==source[at+2]||out[at+3]!==source[at+3])
          throw Error('Unexpected change at '+x+','+y);
      }
    });
  }
  it('respects radius and color difference, preserves antialiased fringes only when not eligible',()=>{
    const w=12,h=12,source=new Uint8Array(w*h*4);
    for(let y=4;y<=7;y++)for(let x=4;x<=7;x++)source.set([0,0,0,x===4?12:255],(y*w+x)*4);
    const step=newEffect('median');
    const small=applyRasterEffects(source,w,h,[{...step,values:[1,18,1]}],null);
    expect([...small]).toEqual([...source]);
    const large=applyRasterEffects(source,w,h,[{...step,values:[2,18,1]}],null);
    expect(large.some(Boolean)).toBe(false);
  });
});

it('applies the common feather once across the whole recipe',()=>{
  const input=Uint8Array.of(18,54,180,255,72,45,191,255);
  const invert=newEffect('invert');
  const result=applyRasterEffects(input,2,1,[invert,invert],Uint8Array.of(128,0));
  expect([...result]).toEqual([18,54,180,255,72,45,191,255]);
});

describe('illustration finishing',()=>{
  it('dilates and erodes coloured strokes without introducing black fringes',()=>{
    const image=new Uint8Array(5*5*4);
    image.set([230,77,180,170],48);
    const fat=applyRasterEffects(image,5,5,[newEffect('thicken')],null);
    expect([...fat.slice(24,28)]).toEqual([230,77,180,170]);
    const thin=applyRasterEffects(fat,5,5,[newEffect('thin')],null);
    expect(thin.filter((_,i)=>i%4===3)).toEqual(new Uint8ClampedArray(image.filter((_,i)=>i%4===3)));
  });
  it('renders all ten effects deterministically and protects unselected pixels',()=>{
    const src=new Uint8Array(72*48*4);
    for(let p=0;p<72*48;p++)src.set([p%256,p%227,p%182,p%17?255:0],p*4);
    const mask=new Uint8Array(72*48).fill(255);mask[0]=0;
    for(const id of ['bloom','fringe','rays','bokeh','vignette','glitch','rimLight','aerial','thicken','thin'] as const){
      const result=applyRasterEffects(src,72,48,[newEffect(id)],mask);
      expect(result.some((v,i)=>v!==src[i]),id).toBe(true);
      expect([...result.slice(0,4)]).toEqual([...src.slice(0,4)]);
      expect(result).toEqual(applyRasterEffects(src,72,48,[newEffect(id)],mask));
    }
  });
});
