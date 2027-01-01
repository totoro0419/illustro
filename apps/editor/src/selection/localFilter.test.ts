import {expect,it} from 'vitest';
import {MaskRasterWorker} from './maskWorker';
import {boundsOfSelection,rasterizeSelection,featherMask,growOrShrink,selectionBorder} from './mask';

it('uses the exact full-image clamp rule for cropped filters and returns document coordinates',async()=>{
  const worker=new MaskRasterWorker();
  for(const [x,y] of [[-3,0],[17,20],[100,76]] as const){
    const mask=rasterizeSelection({type:'ellipse',x,y,width:12.5,height:14.25},107,82);
    const bounds=boundsOfSelection(mask);
    const results=[
      [await worker.feather(mask,4,bounds),featherMask(mask,4)],
      [await worker.adjust(mask,4,'border',bounds),selectionBorder(mask,4)],
      [await worker.adjust(mask,2,'grow',bounds),growOrShrink(mask,2,'grow')],
      [await worker.adjust(mask,3,'shrink',bounds),growOrShrink(mask,3,'shrink')]
    ] as const;
    for(const [actual,expected] of results){
      expect(actual.alpha.every((v,i)=>v===expected.alpha[i])).toBe(true);
      expect(worker.takeBounds(actual)).toEqual(boundsOfSelection(expected));
    }
  }
});
