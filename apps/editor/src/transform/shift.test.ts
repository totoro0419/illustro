import {expect,it} from 'vitest';
import {initialTransform,transformRaster,type Transform} from './geometry';
import {shiftBlocks} from './shift';

it('writes full-precision moves and flips directly to canonical blocks, including trimmed transparent edges',()=>{
  const width=517,height=289;
  const source=new Uint8Array(width*height*4);
  for(let i=0;i<width*height;i++){
    const p=4*i;
    source[p]=i*67;source[p+1]=i>>3;source[p+2]=i^(i>>9);
    source[p+3]=i%4===0?0:i%4===2?255:i*17;
  }
  const moves:Partial<Transform>[]=[
    {dx:257,dy:-82},{dx:-1,dy:4,interpolation:'area'},{sx:-1,dx:21},{sy:-1,dy:44},
    {dx:36.125,dy:51.5},{dx:-25.8,dy:-122.1,sx:-1,sy:-1},{dy:12.125,dx:-254.0625,interpolation:'nearest'},
    {dx:-2062,dy:2.5},{dx:.5,dy:.5},{sx:-1,dx:0.0000000000001,dy:-.1}
  ];
  for(const move of moves){
    const settings={...initialTransform,cx:width/2,cy:height/2,...move};
    const expected=transformRaster(source,width,height,settings);
    const output=shiftBlocks(source,width,height,settings)!;
    for(let index=0;index<output.blocks.length;index++){
      const block=output.blocks[index],x=(index%3)*256,y=Math.floor(index/3)*256;
      const bytes=new Uint8Array(256*256*4);
      for(let row=y;row<Math.min(y+256,height);row++){
        const begin=(row*width+x)*4;
        bytes.set(expected.subarray(begin,begin+Math.min(256,width-x)*4),(row-y)*1024);
      }
      const diff=bytes.findIndex((value,i)=>value!==(block?.[i]??0));
      expect(diff,JSON.stringify({move,index})).toBe(-1);
    }
  }
  expect(shiftBlocks(source,width,height,{...initialTransform,interpolation:'area',dx:1.25})).toBeUndefined();
});
