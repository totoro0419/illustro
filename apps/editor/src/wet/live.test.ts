import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {CoreDocument} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import type {WetStroke} from './panel';
import {wetPresets} from './presets';
import {LivePaint} from './live';
import {WetEngine} from './engine';
import {paintWet} from './paint';

beforeEach(()=>{
  vi.stubGlobal('requestAnimationFrame',()=>1);
  vi.stubGlobal('cancelAnimationFrame',()=>{});
});
afterEach(()=>vi.unstubAllGlobals());

function scene(){
  const doc=new CoreDocument({width:520,height:256}),id=doc.defaultRasterLayerId;
  const show=vi.fn(()=>true),deliver=vi.fn(async()=>{});
  const drawing={paintSymmetry:{mode:'off'},trackPaint(){},showPaintTiles(){},
    showPaperBlock:show,restoreDocumentProjection:deliver} as unknown as BrushSurface;
  const live=new LivePaint(drawing,doc,id,(layer,head,delta)=>{
    expect(head).toBe(doc.head);
    const tx=doc.begin('ink');
    tx.patchLayerRasterTiles(layer,delta.blocks,delta.next);
    tx.commit();
    return {target:layer,shown(){}};
  });
  function line(y:number,red:number,size=28,cancel=false){
    const input=new AbortController(),stroke:WetStroke={
      settings:{...wetPresets[0]!.settings,size,color:[red,80,220-red]},points:[],signal:input.signal,
      documentId:doc.root.documentId,targetLayerId:id,targetRevision:doc.head,selectionKey:null,
      reference:'active',separate:false,source:null,sourceLayerId:id,offset:{x:0,y:0}};
    const pen=live.begin(stroke,null,false);
    pen.append([{x:16,y,t:0,pressure:.8},{x:424,y,t:80,pressure:.8}]);
    if(cancel)input.abort();
    return pen.finish();
  }
  return {doc,id,live,show,deliver,line,bytes:()=>doc.readBaseRasterPixels(id)};
}

it('mixes two queued strokes in order, merging only the display transfer',async()=>{
  const a=scene(),b=scene();
  await Promise.all([a.line(86,210),a.line(86,10)]);
  expect(a.deliver).toHaveBeenCalledTimes(1);
  expect(a.show).toHaveBeenCalled();
  await b.line(86,210);
  a.doc.undo();
  {const pixels=b.bytes();expect(a.bytes().every((v,i)=>v===pixels[i])).toBe(true);}
  a.doc.redo();
  await b.line(86,10);
  {const pixels=b.bytes();expect(a.bytes().every((v,i)=>v===pixels[i])).toBe(true);}
  expect(a.doc.readPixel(a.id,260,86)[3]).toBeGreaterThan(0);
});

it('drains an earlier large stroke if the last input was cancelled',async()=>{
  const a=scene();
  await Promise.all([a.line(65,210,160),a.line(202,10,12,true)]);
  expect(a.live.busy).toBe(false);
  expect(a.deliver).toHaveBeenCalledTimes(1);
  expect(a.doc.readPixel(a.id,256,65)[3]).toBeGreaterThan(0);
  expect(a.doc.readPixel(a.id,256,202)[3]).toBe(0);
});

it('carries the paint supply into the next preview block before the exact worker reply',async()=>{
  const width=512,height=256;
  const seed=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if(x<180||x>=256)seed.set(x<180?[232,58,16,255]:[26,119,209,200],4*(y*width+x));
  }
  // Pause the worker at its first await. Exercise both a single flush
  // and incremental frame budgets without relying on host speed.
  const frames:FrameRequestCallback[]=[];
  vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>frames.push(cb));
  const clock=vi.spyOn(performance,'now');
  try{
    for(const brush of [17,14,4,21,22,23]){
      let time=0;
      clock.mockImplementation(()=>brush===22?time+=6:0);
      frames.length=0;
      const doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
      const setup=doc.begin('underpainting');
      setup.replaceLayerRaster(id,seed.slice());setup.commit();
      const early=new Map<number,Uint8ClampedArray>();
      const drawing={paintSymmetry:{mode:'off'},trackPaint(){},showPaintTiles(){},
        showPaperBlock:({x}:{x:number},pixels:Uint8ClampedArray)=>{
          early.set(x,pixels.slice());return true;
        },async restoreDocumentProjection(){}} as unknown as BrushSurface;
      const session=new LivePaint(drawing,doc,id,(layer,_,delta)=>{
        const tx=doc.begin('mix');
        tx.patchLayerRasterTiles(layer,delta.blocks,delta.next);tx.commit();
        return {target:layer,shown(){}};
      });
      const pen=session.begin({settings:{...wetPresets[brush-1]!.settings,size:80,color:[105,45,180]},
        points:[],signal:new AbortController().signal,documentId:doc.root.documentId,
        targetLayerId:id,targetRevision:doc.head,selectionKey:null,reference:'active',
        separate:false,source:null,sourceLayerId:id,offset:{x:0,y:0}},null,false);
      const points=[{x:45,y:125,pressure:1,t:0},{x:463,y:125,pressure:1,t:300}];
      if(brush===22)points.push({x:45,y:125,pressure:1,t:600});
      pen.append(points);
      const done=pen.finish();
      await Promise.resolve();
      let count=0;
      while(frames.length&&count++<100)frames.shift()!(time);
      if(brush===22)expect(count).toBeGreaterThan(1);
      expect(frames).toHaveLength(0);
      expect(early.size).toBe(2);
      const first=new Map(early);
      await done;
      const actual=doc.readBaseRasterPixels(id);
      for(const [x,pixels] of first){
        expect(pixels.findIndex((v,i)=>v!==actual[(Math.floor(i/1024)*width+x)*4+i%1024]),'brush '+brush+' block '+x).toBe(-1);
      }
    }
  }finally{clock.mockRestore();}
});

it('adopts a complete first contact once, resuming raw pigment and fibres across a block boundary',async()=>{
  const worker=vi.spyOn(WetEngine.prototype,'process');
  try{
    for(const brush of [1,14,24]){
      const {doc,id,live,bytes,show}=scene();
      const {width,height}=doc.root;
      const seed=Uint8Array.from({length:width*height*4},(_,i)=>i%4===3?230:(i*37+(i>>10))%256);
      const setup=doc.begin('underpainting');
      setup.replaceLayerRaster(id,seed.slice());setup.commit();
      // LivePaint pins a revision at creation, so start a session on the
      // underpainting before delivering the first point on its own.
      const session=new LivePaint(live.drawing,doc,id,(layer,_,delta)=>{
        const tx=doc.begin('mix');
        tx.patchLayerRasterTiles(layer,delta.blocks,delta.next);tx.commit();
        return {target:layer,shown(){}};
      });
      const settings={...wetPresets[brush-1]!.settings,size:48,color:[195,40,160]};
      const points=[{x:120,y:118,pressure:.83,t:0},{x:309,y:90,pressure:1,t:204},{x:75,y:104,pressure:.75,t:370}];
      const pen=session.begin({settings,points:[],signal:new AbortController().signal,documentId:doc.root.documentId,
        targetLayerId:id,targetRevision:doc.head,selectionKey:null,reference:'active',
        separate:false,source:null,sourceLayerId:id,offset:{x:0,y:0}},null,false);
      worker.mockClear();
      pen.append(points.slice(0,1));
      await new Promise(resolve=>setTimeout(resolve,0));
      expect(show).toHaveBeenCalled();
      expect(worker).not.toHaveBeenCalled();
      pen.append(points.slice(1));
      await pen.finish();
      const first=worker.mock.calls[0]![0];
      expect(first.kind==='stroke'&&first.setup?.carried).toBeInstanceOf(Float64Array);
      const direct=paintWet({destination:{area:{x:0,y:0,width,height},pixels:new Uint8ClampedArray(seed)},
        reference:null,selection:null,alphaLocked:false,points,offset:{x:0,y:0},settings});
      expect(bytes().findIndex((v,i)=>v!==direct.pixels[i]),'brush '+brush).toBe(-1);
      // A finished single tap never needs a worker session or a resume.
      worker.mockClear();
      const tap=session.begin({settings,points:[],signal:new AbortController().signal,documentId:doc.root.documentId,
        targetLayerId:id,targetRevision:doc.head,selectionKey:null,reference:'active',
        separate:false,source:null,sourceLayerId:id,offset:{x:0,y:0}},null,false);
      tap.append(points.slice(0,1));await tap.finish();
      expect(worker).not.toHaveBeenCalled();
      const tapped=paintWet({destination:{area:{x:0,y:0,width,height},pixels:direct.pixels},
        reference:null,selection:null,alphaLocked:false,points:points.slice(0,1),offset:{x:0,y:0},settings});
      expect(bytes().findIndex((v,i)=>v!==tapped.pixels[i]),'tap '+brush).toBe(-1);
    }
  }finally{worker.mockRestore();}
});
