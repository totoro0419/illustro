import {expect,it} from 'vitest';
import {rasterizeSelection,boundsOfSelection} from './mask';
it('keeps fractional rectangle edges and unaligned scanlines exact',()=>{
  for(const width of [1,3,4,13,35])for(const x of [-2.25,.25,3.75,12.6,20.2]){
    const height=17,y=2.25,w=10.5,h=11.5;
    const rect=rasterizeSelection({type:'rectangle',x,y,width:w,height:h},width,height);
    const poly=rasterizeSelection({type:'polygon',points:[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}]},width,height);
    expect(rect.alpha).toEqual(poly.alpha);
    const hits=[...rect.alpha.keys()].filter(i=>rect.alpha[i]);
    const xs=hits.map(p=>p%width),ys=hits.map(p=>Math.floor(p/width));
    expect(boundsOfSelection(rect)).toEqual(hits.length?{x:Math.min(...xs),y:Math.min(...ys),
      width:Math.max(...xs)-Math.min(...xs)+1,height:Math.max(...ys)-Math.min(...ys)+1}:null);
  }
});
