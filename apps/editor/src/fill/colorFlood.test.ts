import {expect,it} from 'vitest';
import {colorFillRuns,type ColorTrace} from './colorFlood';
import {expandMask} from './coverage';
import {fillMask,type FillSettings} from './pixels';
import {RunPreview} from './runPreview';
import {ExactColorFillPreview} from './liveExactPreview';
import {spans} from './spans';

const rule:FillSettings={method:'color',colorGesture:'cross',tolerance:20,gap:0,opacity:.6,
  color:'#000000',erase:false,contiguous:true,closedOnly:false};

it('extends, rewinds and replaces an exact colour crossing without stale samples',()=>{
  const width=739,height=13,source=new Uint8Array(width*height*4);
  for(let i=0;i<width*height;i++){
    const x=i%width;
    source.set([x<30?51:127,x<20?51:127,x<50?51:127,x%97?255:0],i*4);
  }
  const trace:ColorTrace={};
  for(const data of [source,source.slice().fill(0)]){
    const context={source:data,target:data,width,height,selection:null,alphaLocked:false,asSelection:false};
    const preview=new RunPreview(context),exact=new ExactColorFillPreview(context);
    for(const path of [[1],[1,24],[1,24,190],[1,24],[10,129],[10,129,366]]){
      const points=path.map(x=>({x,y:8}));
      const runs=colorFillRuns(data,width,height,rule,points,null,undefined,trace)!;
      const mask=fillMask(data,width,height,rule,points,null,null);
      expect(expandMask(runs,width,height).alpha.every((v,i)=>v===mask.alpha[i])).toBe(true);
      const image=exact.render(rule,points).preview;
      const projected=preview.render(rule,new Set(),runs);
      expect([projected.width,projected.height]).toEqual([image.width,image.height]);
      expect(projected.pixels.every((v,i)=>v===image.pixels[i])).toBe(true);
    }
  }
});

it('tests only new intervals in a solid island and reports canvas contact',()=>{
  let hits=0;
  const area=new Uint8Array(257*123);
  expect(spans(257,123,323,i=>{hits++;return !area[i];},i=>{area[i]=1;})).toBe(true);
  expect(hits).toBe(area.length);
  expect(area.every(Boolean)).toBe(true);
  const runs=colorFillRuns(new Uint8Array(area.length*4),257,123,rule,[{x:129,y:67}],null)!;
  expect([...runs]).toEqual([0,0,257,123,255]);
});

it('keeps fragmented final fills ordered across chunks and leaves previews on the dense fallback',()=>{
  const width=127,height=2050,source=new Uint8Array(width*height*4);
  // Solid rows connect the narrow fingers. Every 173 rows leave an extra
  // solid row to check vertical merges as well as the one-pixel spans.
  for(let y=1;y<height;y+=2)if(y%173)
    for(let x=1;x<width;x+=2)source[(y*width+x)*4+3]=255;
  const mask=new Uint8Array(width*height),expected:number[]=[];
  spans(width,height,0,i=>!mask[i]&&!source[4*i+3],i=>{mask[i]=255;},(start,end)=>{
    const x=start%width,y=Math.floor(start/width),w=end-start,last=expected.length-5;
    if(last>=0&&expected[last]===x&&expected[last+2]===w&&expected[last+1]!+expected[last+3]! ===y)
      expected[last+3]!++;
    else expected.push(x,y,w,1,255);
  });
  const points=[{x:0,y:0}],trace:ColorTrace={};
  expect(expected.length).toBeGreaterThan(2*128000);
  expect(colorFillRuns(source,width,height,rule,points,null,undefined,trace)).toBeUndefined();
  expect(trace.last).toBeUndefined();
  const runs=colorFillRuns(source,width,height,rule,points,null)!;
  expect(runs.length).toBe(expected.length);
  expect(runs.every((v,i)=>v===expected[i])).toBe(true);
});
