import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {CoreDocument} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import type {WetStroke} from './panel';
import {wetPresets} from './presets';
import {LivePaint} from './live';
import {WetEngine} from './engine';
import {WetRaster} from './raster';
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
  function line(y:number,red:number,size=28,cancel=false,preset=1){
    const input=new AbortController(),stroke:WetStroke={
      settings:{...wetPresets[preset-1]!.settings,size,color:[red,80,220-red]},points:[],signal:input.signal,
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

it('sends only populated rows of a fresh layer and preserves each overlapping oil stroke',async()=>{
  const a=scene(),b=scene(),worker=vi.spyOn(WetEngine.prototype,'process');
  const lines=[[112,188],[96,75],[116,50]] as const;
  try{
    await Promise.all(lines.map(([y,red])=>a.line(y,red,64,false,14)));
    const seeds=worker.mock.calls.flatMap(([m])=>m.kind==='stroke'?m.incoming.map(p=>p.input.destination):[]);
    expect(seeds.some(s=>s.firstRow&&s.pixels&&s.pixels.length<4*s.area.width*s.area.height)).toBe(true);
    expect(a.deliver).toHaveBeenCalledTimes(1);
    a.doc.undo();a.doc.undo();
    for(const [i,[y,red]] of lines.entries()){
      if(i)a.doc.redo();
      await b.line(y,red,64,false,14);
      const expected=b.bytes();
      expect(a.bytes().findIndex((v,k)=>v!==expected[k])).toBe(-1);
    }
  }finally{worker.mockRestore();}
});

it('combines all exact replies between frames without retransmitting the earlier stroke',async()=>{
  vi.useFakeTimers({toFake:['setTimeout']});
  const clock=vi.spyOn(performance,'now').mockReturnValue(0);
  const frames=new Map<number,FrameRequestCallback>();
  let serial=0;
  vi.stubGlobal('requestAnimationFrame',(draw:FrameRequestCallback)=>{frames.set(++serial,draw);return serial;});
  vi.stubGlobal('cancelAnimationFrame',(id:number)=>frames.delete(id));
  const worker=vi.spyOn(WetEngine.prototype,'process');
  try{
    const {doc,id,live}=scene();
    const visible=new Uint8ClampedArray(256*256*4);
    const show=vi.spyOn(live.drawing,'showPaperBlock').mockImplementation((area,pixels,damage=area)=>{
      for(let y=damage.y;y<damage.y+damage.height;y++){
        const offset=4*(y*area.width+damage.x);
        visible.set(pixels.subarray(offset,offset+damage.width*4),offset);
      }
      expect(visible.findIndex((v,i)=>v!==pixels[i])).toBe(-1);
      return true;
    });
    const flush=()=>{
      const callbacks=[...frames.values()];
      frames.clear();for(const draw of callbacks)draw(0);
    };
    const pen=live.begin({settings:{...wetPresets[0]!.settings,size:84,color:[96,80,230]},
      points:[],signal:new AbortController().signal,documentId:doc.root.documentId,
      targetLayerId:id,targetRevision:doc.head,selectionKey:null,reference:'active',
      separate:false,source:null,sourceLayerId:id,offset:{x:0,y:0}},null,false);
    pen.append([{x:48,y:196,t:0,pressure:1},{x:173,y:60,t:130,pressure:1}]);
    await vi.runAllTimersAsync();flush();
    show.mockClear();worker.mockClear();
    for(const point of [{x:204,y:51,t:136},{x:180,y:76,t:154},{x:173,y:60,t:172}]){
      pen.append([{...point,pressure:1}]);
      await vi.runAllTimersAsync();
    }
    expect(worker.mock.calls.filter(([m])=>m.kind==='stroke')).toHaveLength(3);
    expect(show).not.toHaveBeenCalled();
    flush();
    expect(show).toHaveBeenCalledTimes(1);
    const damage=show.mock.calls[0]![2]!;
    expect(damage.x).toBeGreaterThanOrEqual(128);
    expect(damage.y+damage.height).toBeLessThanOrEqual(128);
    const done=pen.finish();await vi.runAllTimersAsync();await done;
  }finally{worker.mockRestore();clock.mockRestore();vi.useRealTimers();}
});

it('never replaces an untouched page when blurring transparent paint',async()=>{
  const a=scene(),head=a.doc.head;
  await a.line(100,110,160,false,24);
  expect(a.show).not.toHaveBeenCalled();
  expect(a.deliver).not.toHaveBeenCalled();
  expect(a.doc.head).toBe(head);
});

it('rebases queued oil contacts once on the next frame instead of replaying them during commit',async()=>{
  const a=scene(),before=a.doc.head;
  const frames=new Map<number,FrameRequestCallback>();
  let serial=0;
  vi.stubGlobal('requestAnimationFrame',(draw:FrameRequestCallback)=>{frames.set(++serial,draw);return serial;});
  vi.stubGlobal('cancelAnimationFrame',(id:number)=>frames.delete(id));
  const revisions:typeof before[]=[];
  a.show.mockImplementation(()=>{revisions.push(a.doc.head);return true;});
  const first=a.line(85,90,64,false,14),second=a.line(85,150,64,false,14);
  await first;
  const middle=a.doc.head;
  expect(middle).not.toBe(before);
  expect(revisions).not.toContain(middle);
  const pending=[...frames.values()];
  frames.clear();
  expect(pending).toHaveLength(1);
  pending[0]!(performance.now());
  expect(revisions).toContain(middle);
  await second;
  expect(a.doc.head).not.toBe(middle);
  expect(a.deliver).toHaveBeenCalledTimes(1);
});

it('retains complete Undo tiles while sending only the touched initial preview tile',async()=>{
  const {doc,id,live,show}=scene();
  show.mockReturnValue(false);
  const tiles=vi.spyOn(live.drawing,'showPaintTiles');
  const pen=live.begin({settings:{...wetPresets[0]!.settings,size:18,color:[90,150,180]},
    points:[],signal:new AbortController().signal,documentId:doc.root.documentId,
    targetLayerId:id,targetRevision:doc.head,selectionKey:null,reference:'active',
    separate:false,source:null,sourceLayerId:id,offset:{x:0,y:0}},null,false);
  pen.append([{x:42,y:42,t:0,pressure:.8}]);
  await pen.finish();
  expect(tiles.mock.calls[0]![1].map(tile=>tile.key)).toEqual(['0,0']);
  expect(doc.readPixel(id,42,42)[3]).toBeGreaterThan(0);
  doc.undo();
  expect(doc.readPixel(id,42,42)[3]).toBe(0);
  doc.redo();
  expect(doc.readPixel(id,42,42)[3]).toBeGreaterThan(0);
  expect(doc.readPixel(id,150,150)[3]).toBe(0);
});

it('sends empty pages without pixel buffers, preserving painted pages on the next contact',async()=>{
  const {line}=scene(),worker=vi.spyOn(WetEngine.prototype,'process');
  try{
    await line(100,195,160);
    const first=worker.mock.calls[0]![0],last=worker.mock.calls.at(-1)![0];
    expect(first.kind==='stroke'&&first.incoming.length>0&&
      first.incoming.every(b=>b.input.destination.pixels===null)).toBe(true);
    expect(last.kind==='stroke'&&last.last).toBe(true);
    worker.mockClear();
    await line(100,25,160);
    const next=worker.mock.calls[0]![0];
    expect(next.kind==='stroke'&&next.incoming.some(b=>b.input.destination.pixels?.some(v=>v))).toBe(true);
  }finally{worker.mockRestore();}
});

it('preserves independent queued previews and replaces their exact tiles in order',async()=>{
  const {doc,id,live,show}=scene();
  show.mockReturnValue(false);
  const tiles=vi.spyOn(live.drawing,'showPaintTiles'),preview=vi.spyOn(WetRaster,'preview');
  try{
    await Promise.all([42,298].map(x=>{
      const pen=live.begin({settings:{...wetPresets[0]!.settings,size:18,color:[155,60,90]},
        points:[],signal:new AbortController().signal,documentId:doc.root.documentId,
        targetLayerId:id,targetRevision:doc.head,selectionKey:null,reference:'active',
        separate:false,source:null,sourceLayerId:id,offset:{x:0,y:0}},null,false);
      pen.append([{x,y:42,t:0,pressure:.8}]);
      return pen.finish();
    }));
    expect(preview).toHaveBeenCalledTimes(2);
    const sent=tiles.mock.calls.flatMap(([,items])=>items);
    expect([...new Set(sent.map(t=>t.key))].sort()).toEqual(['0,0','2,0']);
    for(const [key,x] of [['0,0',42],['2,0',298]] as const){
      const tile=sent.filter(t=>t.key===key).at(-1)!;
      const offset=4*(42*128+42);
      expect(Array.from(tile.pixels.subarray(offset,offset+4))).toEqual(doc.readPixel(id,x,42));
    }
  }finally{preview.mockRestore();}
});

it('commits only complete local queued contacts directly, including wet edges and partial masks',async()=>{
  const worker=vi.spyOn(WetEngine.prototype,'process');
  const clock=vi.spyOn(performance,'now').mockReturnValue(0);
  try{
    for(const [preset,x] of [[1,350],[14,350],[24,350],[24,298]] as const){
      const {doc,id,live,bytes}=scene(),{width,height}=doc.root;
      const area={x:0,y:0,width,height};
      const seed=Uint8Array.from({length:width*height*4},(_,i)=>(i*17+(i>>6))&255);
      const setup=doc.begin('underpainting');
      setup.replaceLayerRaster(id,seed.slice());setup.commit();
      const session=new LivePaint(live.drawing,doc,id,(layer,_,delta)=>{
        const tx=doc.begin('paint');
        tx.patchLayerRasterTiles(layer,delta.blocks,delta.next);tx.commit();
        return {target:layer,shown(){}};
      });
      const mask={width,height,alpha:Uint8Array.from({length:width*height},(_,i)=>i%7?173:0)};
      const first=[{x:243,y:128,pressure:1}],second=[{x,y:128,pressure:1},{x:x+21,y:137,pressure:.8}];
      const initial={...wetPresets[13]!.settings,size:20,color:[17,154,75]};
      const settings={...wetPresets[preset-1]!.settings,size:64,color:[171,90,46]};
      function stroke(s:WetStroke['settings'],points:typeof first){
        const pen=session.begin({settings:s,points:[],signal:new AbortController().signal,documentId:doc.root.documentId,
          targetLayerId:id,targetRevision:doc.head,selectionKey:null,reference:'active',separate:false,
          source:null,sourceLayerId:id,offset:{x:0,y:0}},mask,false);
        pen.append(points);return pen.finish();
      }
      worker.mockClear();
      await Promise.all([stroke(initial,first),stroke(settings,second)]);
      const offloaded=worker.mock.calls.filter(([m])=>m.kind==='stroke'&&m.setup?.settings.size===64);
      // At x=298 the footprint fits the second page but the blur halo
      // reaches into the previous one, whose contents just changed.
      expect(offloaded.length).toBe(x===298?1:0);
      const render=(pixels:Uint8ClampedArray,s:WetStroke['settings'],points:typeof first)=>
        paintWet({destination:{area,pixels},settings:s,points,selection:mask.alpha,reference:null,
          alphaLocked:false,offset:{x:0,y:0}}).pixels;
      const before=render(new Uint8ClampedArray(seed),initial,first);
      const expected=render(before,settings,second);
      expect(bytes().findIndex((v,i)=>v!==expected[i])).toBe(-1);
      doc.undo();
      expect(bytes().findIndex((v,i)=>v!==before[i])).toBe(-1);
      doc.redo();
      expect(bytes().findIndex((v,i)=>v!==expected[i])).toBe(-1);
    }
  }finally{clock.mockRestore();worker.mockRestore();}
});

it('drains an earlier large stroke if the last input was cancelled',async()=>{
  const a=scene();
  await Promise.all([a.line(65,210,160),a.line(202,10,12,true)]);
  expect(a.live.busy).toBe(false);
  expect(a.deliver).toHaveBeenCalledTimes(1);
  expect(a.doc.readPixel(a.id,256,65)[3]).toBeGreaterThan(0);
  expect(a.doc.readPixel(a.id,256,202)[3]).toBe(0);
});

it('does not replay a cancelled prefix or a delayed worker reply into the next stroke',async()=>{
  const {doc,id,live,line,bytes,deliver,show}=scene(),control=scene();
  const controller=new AbortController(),process=WetEngine.prototype.process;
  let waiting!:()=>void,resume!:()=>void;
  const arrived=new Promise<void>(ok=>{waiting=ok;});
  const blocked=new Promise<void>(ok=>{resume=ok;});
  let pause=true;
  const worker=vi.spyOn(WetEngine.prototype,'process').mockImplementation(async function(this:WetEngine,packet){
    const reply=await process.call(this,packet);
    if(packet.kind==='stroke'&&pause){
      pause=false;
      waiting();await blocked;
    }
    return reply;
  });
  try{
    const pen=live.begin({settings:{...wetPresets[0]!.settings,size:42,color:[180,40,115]},
      points:[],signal:controller.signal,documentId:doc.root.documentId,
      targetLayerId:id,targetRevision:doc.head,selectionKey:null,reference:'active',
      separate:false,source:null,sourceLayerId:id,offset:{x:0,y:0}},null,false);
    pen.append([{x:251,y:85,t:0,pressure:.8}]);
    await new Promise(resolve=>setTimeout(resolve,0));
    expect(show).toHaveBeenCalled();
    pen.append([{x:503,y:86,t:100,pressure:1},{x:41,y:88,t:220,pressure:.97}]);
    await arrived;
    const first=worker.mock.calls[0]![0];
    expect(first.kind==='stroke'&&first.setup?.carried).toBeInstanceOf(Float64Array);
    controller.abort();
    const next=line(86,34);
    resume();
    await Promise.all([pen.finish(),next]);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(live.busy).toBe(false);
    await control.line(86,34);
    const expected=control.bytes();
    expect(bytes().findIndex((v,i)=>v!==expected[i])).toBe(-1);
  }finally{resume();worker.mockRestore();}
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

it('moves an owned halo into the worker, then receives only its newly painted crop',async()=>{
  const {doc,id,live,bytes}=scene(),{width,height}=doc.root;
  const seed=Uint8Array.from({length:width*height*4},(_,i)=>(i*43+(i>>7))%256);
  const setup=doc.begin('underpainting');
  setup.replaceLayerRaster(id,seed.slice());setup.commit();
  const session=new LivePaint(live.drawing,doc,id,(layer,_,delta)=>{
    const tx=doc.begin('wash');
    tx.patchLayerRasterTiles(layer,delta.blocks,delta.next);tx.commit();
    return {target:layer,shown(){}};
  });
  const settings={...wetPresets[0]!.settings,size:248,diffusion:.8,color:[146,32,173]};
  const points=[{x:65,y:126,t:0,pressure:1},{x:188,y:112,t:61,pressure:1}];
  const worker=vi.spyOn(WetEngine.prototype,'process'),read=vi.spyOn(doc,'readResolvedBlock');
  try{
    const pen=session.begin({settings,points:[],signal:new AbortController().signal,documentId:doc.root.documentId,
      targetLayerId:id,targetRevision:doc.head,selectionKey:null,reference:'active',
      separate:false,source:null,sourceLayerId:id,offset:{x:0,y:0}},null,false);
    pen.append(points.slice(0,1));
    await new Promise(resolve=>setTimeout(resolve,0));
    const first=worker.mock.calls[0]![0];
    const neighbour=first.kind==='stroke'?first.incoming.find(page=>page.key===1):undefined;
    const copy=read.mock.results[read.mock.calls.findIndex(([,x])=>x===1)]?.value;
    pen.append(points.slice(1));await pen.finish();
    expect(neighbour?.input.seeded).toBe(true);
    expect(copy).toBeInstanceOf(Uint8ClampedArray);
    expect(neighbour?.input.destination.pixels).toBe(copy);
    let received=0;
    for(const call of worker.mock.results)if(call.type==='return'){
      const reply=await call.value;
      if(reply?.kind==='stroke')for(const patch of reply.patches)if(patch.area.x>=256){
        expect(patch.pixels.byteLength).toBeLessThan(256*256*4);
        received++;
      }
    }
    expect(received).toBeGreaterThan(0);
    const direct=paintWet({destination:{area:{x:0,y:0,width,height},pixels:new Uint8ClampedArray(seed)},
      reference:null,selection:null,alphaLocked:false,points,offset:{x:0,y:0},settings});
    expect(bytes().findIndex((v,i)=>v!==direct.pixels[i])).toBe(-1);
  }finally{worker.mockRestore();read.mockRestore();}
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

it('keeps a multi-page prefix exact and transfers its pigment once on a burst',async()=>{
  const {doc,id,live,bytes,show}=scene();
  const worker=vi.spyOn(WetEngine.prototype,'process');
  const clock=vi.spyOn(performance,'now').mockReturnValue(0);
  try{
    const settings={...wetPresets[0]!.settings,size:48,color:[66,80,190]};
    const pen=live.begin({settings,points:[],signal:new AbortController().signal,documentId:doc.root.documentId,
      targetLayerId:id,targetRevision:doc.head,selectionKey:null,reference:'active',
      separate:false,source:null,sourceLayerId:id,offset:{x:0,y:0}},null,false);
    const points=[244,255,267,280,472,118].map((x,i)=>({x,y:131,pressure:.76+i*.04,t:i*25}));
    for(const point of points.slice(0,4)){
      pen.append([point]);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    expect(show.mock.calls.length).toBeGreaterThan(2);
    expect(worker).not.toHaveBeenCalled();
    pen.append(points.slice(4));
    await pen.finish();
    const first=worker.mock.calls[0]![0];
    expect(first.kind==='stroke'&&first.incoming.filter(page=>page.resume?.pool).length).toBe(2);
    const {width,height}=doc.root;
    const direct=paintWet({destination:{area:{x:0,y:0,width,height},pixels:new Uint8ClampedArray(width*height*4)},
      reference:null,selection:null,alphaLocked:false,points,offset:{x:0,y:0},settings});
    expect(bytes().findIndex((v,i)=>v!==direct.pixels[i])).toBe(-1);
  }finally{worker.mockRestore();clock.mockRestore();}
});

it('does not replace visible queued oil with the start of its replay after a commit',async()=>{
  const a=scene();
  const frames=new Map<number,FrameRequestCallback>();
  let serial=0;
  vi.stubGlobal('requestAnimationFrame',(draw:FrameRequestCallback)=>{frames.set(++serial,draw);return serial;});
  vi.stubGlobal('cancelAnimationFrame',(id:number)=>frames.delete(id));
  const clock=vi.spyOn(performance,'now').mockReturnValue(0);
  try{
    const first=a.line(85,90,64,false,14),second=a.line(85,150,64,false,14);
    await first;
    expect(a.show).toHaveBeenCalled();
    a.show.mockClear();
    const pending=[...frames.values()];
    frames.clear();
    expect(pending).toHaveLength(1);
    let now=0;
    clock.mockImplementation(()=>now+=6);
    pending[0]!(0);
    expect(a.show).not.toHaveBeenCalled();
    clock.mockReturnValue(0);
    await second;
    expect(a.show).toHaveBeenCalled();
    expect(a.deliver).toHaveBeenCalledTimes(1);
  }finally{clock.mockRestore();}
});

it('starts a completed oil burst at the pen end without reordering its edits',async()=>{
  const a=scene(),sequential=scene();
  const preview=vi.spyOn(WetRaster,'preview');
  try{
    const first=a.line(85,90,64,false,14),second=a.line(85,150,64,false,14);
    await Promise.resolve();
    expect(preview.mock.calls[0]?.[2].x).toBe(256);
    await Promise.all([first,second]);
    await sequential.line(85,90,64,false,14);
    await sequential.line(85,150,64,false,14);
    const expected=sequential.bytes();
    expect(a.bytes().findIndex((v,i)=>v!==expected[i])).toBe(-1);
  }finally{preview.mockRestore();}
});

it('retains every interleaved oil contact when a mirrored path crosses the same pages',async()=>{
  const a=scene();
  Object.assign(a.live.drawing,{paintSymmetry:{mode:'mirror',x:0,y:128,angle:0,count:2,erase:false}});
  const settings={...wetPresets[13]!.settings,size:42,color:[180,80,40]};
  const points=Array.from({length:14},(_,i)=>({x:42+(i%2)*310,y:111+i*2,t:i*37,pressure:.75+i*.01}));
  const pen=a.live.begin({settings,points:[],signal:new AbortController().signal,documentId:a.doc.root.documentId,
    targetLayerId:a.id,targetRevision:a.doc.head,selectionKey:null,reference:'active',
    separate:false,source:null,sourceLayerId:a.id,offset:{x:0,y:0}},null,false);
  for(const p of points)pen.append([p]);
  await pen.finish();
  const area={x:0,y:0,width:520,height:256};
  const render=(pixels:Uint8ClampedArray,path:typeof points)=>paintWet({settings,points:path,
    destination:{area,pixels},reference:null,selection:null,offset:{x:0,y:0},alphaLocked:false}).pixels;
  const base=new Uint8ClampedArray(area.width*area.height*4);
  const expected=render(render(base,points),points.map(p=>({...p,y:256-p.y})));
  expect(a.bytes().findIndex((v,i)=>v!==expected[i])).toBe(-1);
  a.doc.undo();
  expect(a.bytes().every(v=>v===0)).toBe(true);
});
