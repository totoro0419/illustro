import {describe,expect,it} from 'vitest';
import {CanvasView} from '../canvasView';
import {containedArtwork,visiblePaper} from './workTransition';

describe('travel between decoded work thumbnails and actual canvas geometry',()=>{
  const area={left:40,top:20,width:800,height:600};
  it('excludes horizontal and vertical padding',()=>{
    expect(containedArtwork(area,100,200)).toEqual({left:290,top:20,width:300,height:600});
    expect(containedArtwork(area,200,100)).toEqual({left:40,top:120,width:800,height:400});
  });
  it('uses paper coordinates in the document viewport, including saved offsets',()=>{
    const view=new CanvasView(400,200,.94);
    view.resize(area.width,area.height);
    view.pan(10,20);
    expect(visiblePaper(area,view.state)).toEqual({left:74,top:152,width:752,height:376});
  });
  it('skips a cropped, rotated, reflected, repeated or mismatched view',()=>{
    const view=new CanvasView(400,200,.94);
    view.resize(area.width,area.height);
    for(const bad of [{zoom:10},{panX:100},{panY:150},{rotation:.5},{flipX:true},{flipY:true},{seamless:true},{reference:true},{cssWidth:640}]){
      expect(visiblePaper(area,{...view.state,...bad})).toBeNull();
    }
  });
});
