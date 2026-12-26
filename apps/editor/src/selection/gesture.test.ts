import {expect,it} from 'vitest';
import {selectFromPixels} from './autoSelect';
import {SelectionBrushDraft,selectionDraft,selectionGuide,selectionSamples} from './gesture';
import {brushSelection,rasterizeSelection} from './mask';

it('matches even-odd subpixel coverage on reversed, overlapping, clipped and crossing edges',()=>{
  let seed=1286;
  const rand=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
  const width=39,height=23;
  for(let sample=0;sample<40;sample++){
    const points=Array.from({length:3+sample},()=>({x:Math.floor(rand()*240-40)/4,y:Math.floor(rand()*124-14)/4}));
    points.push(points[0]!);
    const expected=new Uint8Array(width*height);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      let count=0;
      for(const sy of [y+.25,y+.75])for(const sx of [x+.25,x+.75]){
        let inside=false;
        for(let i=1;i<points.length;i++){
          const a=points[i]!,b=points[i-1]!;
          if((a.y>sy)!==(b.y>sy)&&sx<(b.x-a.x)*(sy-a.y)/(b.y-a.y)+a.x)inside=!inside;
        }
        if(inside)count++;
      }
      expected[y*width+x]=count*255/4;
    }
    expect(rasterizeSelection({type:'lasso',points},width,height).alpha).toEqual(expected);
  }
});

it('keeps the tail of very long lassos without expanding bounds as function arguments',()=>{
  const points=Array.from({length:150000},(_,i)=>({x:i/150000*8,y:0}));
  points.push({x:8,y:0},{x:8,y:5},{x:0,y:5});
  expect(rasterizeSelection({type:'lasso',points},8,5).alpha).toEqual(new Uint8Array(40).fill(255));
});

it('keeps batched pointer samples and falls back on an empty list',()=>{
  const samples=[{clientX:4},{clientX:12}];
  const event={getCoalescedEvents:()=>samples} as unknown as PointerEvent;
  expect(selectionSamples(event)).toEqual(samples);
  samples.length=0;
  expect(selectionSamples(event)).toEqual([event]);
});

it('uses the fitted bounds and document axes for the live guide, even when rotated',()=>{
  const points=[{x:3,y:1},{x:4,y:2}],corners=[{x:2,y:3},{x:14,y:11}];
  const rotated=({x,y}:{x:number;y:number})=>({x:105-y*2,y:17+x*2});
  const ellipse=selectionDraft('ellipse',points,corners);
  expect(ellipse).toEqual({type:'ellipse',x:2,y:3,width:12,height:8});
  expect(selectionGuide(ellipse,rotated)).toEqual({
    transform:'matrix(0 2 -2 0 105 17)',d:'M 2 7 a 6 4 0 1 0 12 0 a 6 4 0 1 0 -12 0'
  });
  const rect=selectionDraft('rectangle',corners.slice().reverse(),null);
  expect(selectionGuide(rect,rotated).d).toBe('M 2 3 h 12 v 8 h -12 Z');
});

it('appends brush preview segments once, including the final mark beyond 10,000 points',()=>{
  const draft=new SelectionBrushDraft(),points=[{x:4,y:8,pressure:.7}];
  const settings={size:6,opacity:.23,hardness:.7},k=.5,width=40,height=25;
  const compare=()=>{
    const expected=brushSelection({width,height,alpha:new Uint8Array(width*height)},
      points.map(p=>({x:p.x*k,y:p.y*k,pressure:p.pressure})),{...settings,size:settings.size*k,mode:'add'});
    expect(draft.render(width,height,k,{points,...settings})).toEqual(expected);
    expect(draft.render(width,height,k,{points,...settings})).toEqual(expected);
  };
  compare();
  for(let i=0;i<10002;i++)points.push({x:i%20,y:3+i%19,pressure:.3+i%3*.25});
  points.push({x:70,y:40,pressure:1});
  compare();
  expect(draft.render(width,height,k,{points,...settings}).alpha[20*width+35]).toBeGreaterThan(0);
  settings.hardness=.5;compare();
  points.length=1;compare();
});

it('selects connected clear pixels regardless of hidden imported RGB without crossing opaque ink',()=>{
  const pixels=new Uint8Array([10,120,80,0, 247,0,255,0, 247,0,255,255, 0,0,0,0]);
  const options={width:4,height:1,action:'color' as const,seedX:0,seedY:0,tolerance:0,brightnessMin:0,brightnessMax:255};
  expect([...selectFromPixels(pixels,{...options,connected:true}).alpha]).toEqual([255,255,0,0]);
  expect([...selectFromPixels(pixels,{...options,connected:false}).alpha]).toEqual([255,255,0,255]);
});

it('includes the exact endpoint of every neutral brightness band, including white',()=>{
  const pixels=Uint8Array.from({length:256*4},(_,i)=>i%4===3?255:i>>2);
  for(let level=0;level<=255;level++){
    const result=selectFromPixels(pixels,{width:256,height:1,action:'brightness',seedX:level,seedY:0,
      tolerance:0,connected:true,brightnessMin:level,brightnessMax:level});
    expect(result.alpha[level],String(level)).toBe(255);
    expect(result.alpha.indexOf(255)).toBe(level);
    expect(result.alpha.lastIndexOf(255)).toBe(level);
  }
});
