import {describe,it,expect,vi} from 'vitest';
// @ts-ignore: Node test-only import; browser application intentionally excludes Node types.
import {inflateSync} from 'node:zlib';
import {CoreDocument} from '@illustro/core';
import {CanonicalBuilder,referenceBrushes,type StrokeRecord} from '@illustro/brush-rt';
import {EditorController} from '../controller';
import {cropCanvas} from '../canvasGeometry';
import {cropSelectionMask,maskImage} from '../selection/mask';
import {captureExport,compositeLayer,encodePng,exportFileName,exportImage,flattenOnWhite,renderFrozenArtwork} from './basicExport';

describe('M06 exact export pixel and state contracts',()=>{
  it('composites formal layer order using straight alpha, including partial alpha',()=>{
    const under=new Uint8ClampedArray([255,0,0,255, 0,0,0,0, 100,10,20,255]);
    const upper=new Uint8Array([0,0,255,128, 10,20,30,128, 200,0,0,255]);
    compositeLayer(under,upper,1);
    expect([...under]).toEqual([127,0,128,255, 10,20,30,128, 200,0,0,255]);
  });
  it('does not turn empty or erased pixels black in JPEG white-matte policy',()=>{
    const result=flattenOnWhite(new Uint8ClampedArray([22,33,44,0, 0,0,0,255, 100,40,20,128]));
    expect([...result.slice(0,8)]).toEqual([255,255,255,255,0,0,0,255]);
    expect([...result.slice(8)]).toEqual([177,147,137,255]);
  });
  it('encodes hidden RGB and partial alpha losslessly to valid RGBA PNG',async()=>{
    const width=2,height=2,pixels=new Uint8ClampedArray([
      31,42,53,0, 100,200,30,128,
      0,0,0,255, 255,255,255,0
    ]);
    const blob=await encodePng(pixels,width,height),bytes=new Uint8Array(await blob.arrayBuffer());
    expect(blob.type).toBe('image/png');
    expect([...bytes.slice(0,8)]).toEqual([137,80,78,71,13,10,26,10]);
    expect([...bytes.slice(16,24)]).toEqual([0,0,0,2,0,0,0,2]);
    expect([...bytes.slice(24,29)]).toEqual([8,6,0,0,0]);
    let at=8,zipped=new Uint8Array();
    while(at<bytes.length){const len=(bytes[at]!<<24|bytes[at+1]!<<16|bytes[at+2]!<<8|bytes[at+3]!)>>>0;
      const type=String.fromCharCode(...bytes.slice(at+4,at+8));
      if(type==='IDAT')zipped=bytes.slice(at+8,at+8+len);
      at+=12+len;
    }
    const raw=inflateSync(zipped);
    expect([...raw]).toEqual([0,...pixels.slice(0,8),0,...pixels.slice(8)]);
  });
  it('writes the requested physical resolution into a PNG without changing its pixels',async()=>{
    const image=Uint8ClampedArray.of(24,30,48,175);
    const blob=await encodePng(image,1,1,300);
    const buffer=await blob.arrayBuffer(),view=new DataView(buffer),bytes=new Uint8Array(buffer);
    let density:number[]|undefined;
    for(let at=8;at<bytes.length;at+=12+view.getUint32(at)){
      if(String.fromCharCode(...bytes.subarray(at+4,at+8))==='pHYs')
        density=[view.getUint32(at+8),view.getUint32(at+12),view.getUint8(at+16)];
    }
    expect(density).toEqual([11811,11811,1]);
  });
  it('freezes root and layer ordering at revision without altering history or save logic',()=>{
    const doc=new CoreDocument({width:64,height:48,name:'Drawing',colorProfileId:'srgb'});
    const before=doc.head,sequence=doc.commitSequence,old=captureExport(doc);
    expect(old.revision).toBe(before);
    expect(old.layers).toHaveLength(1);
    doc.addRasterLayerAbove(doc.defaultRasterLayerId);
    expect(old.layers).toHaveLength(1);
    expect(old.revision).not.toBe(doc.head);
    expect(doc.commitSequence).toBe(sequence+1n);
    const next=captureExport(doc);
    expect(next.layers).toHaveLength(2);
    expect(next.width).toBe(64);
    expect(next.height).toBe(48);
    expect(doc.canUndo).toBe(true);
  });
  it('normalizes filename extension for all three formats',()=>{
    expect(exportFileName('あいう.illustro','png')).toBe('あいう.png');
    expect(exportFileName('x.jpeg','webp')).toBe('x.webp');
    expect(exportFileName('x.png','jpeg')).toBe('x.jpg');
  });
  it('freezes real stroke A before an additional real stroke B and leaves history unchanged',async()=>{
    const controller=new EditorController(128,128);
    const record=(x:number):StrokeRecord=>{
      const brush=referenceBrushes.find(p=>p.id==='foundation-g-pen')??referenceBrushes[0]!;
      const builder=new CanonicalBuilder(brush,[1,2]);
      const point=(px:number,t:number)=>({x:px,y:32,t,pressure:1,pointerType:'pen',tilt:0,azimuth:0,twist:0});
      builder.accept(point(x,1));builder.accept(point(x+12,20));builder.finish();
      return builder.record();
    };
    await controller.finishStroke(controller.target(),record(18));
    const fixed=captureExport(controller.document),headA=fixed.revision,sequenceA=controller.document.commitSequence;
    await controller.finishStroke(controller.target(),record(98));
    expect(fixed.strokes).toHaveLength(1);
    expect(fixed.strokes[0]?.record.raw[0]?.x).toBe(18);
    expect(fixed.revision).toBe(headA);
    expect(controller.document.head).not.toBe(headA);
    expect(controller.document.commitSequence).toBe(sequenceA+1n);
    expect(controller.document.canUndo).toBe(true);
  });
  it('encodes a large PNG at requested pixel dimensions without a rendered screenshot',async()=>{
    const width=2048,height=1024,pixels=new Uint8ClampedArray(width*height*4);
    pixels.set([33,77,191,128],(width*490+1020)*4);
    const blob=await encodePng(pixels,width,height),bytes=new Uint8Array(await blob.slice(0,29).arrayBuffer());
    expect(blob.type).toBe('image/png');
    expect([...bytes.slice(16,24)]).toEqual([0,0,8,0,0,0,4,0]);
    expect(blob.size).toBeGreaterThan(200);
  });

});

it('reads the captured materialized revision on demand, even after further editing',async()=>{
  const doc=new CoreDocument({width:2,height:1}),id=doc.defaultRasterLayerId;
  const seed=doc.begin('snapshot');
  seed.resizeDocument(2,1,'document.canvas-resize',new Map([[id,Uint8Array.of(20,30,40,255,11,22,33,140)]]));
  seed.commit();
  const fixed=captureExport(doc);
  const next=doc.begin('change');next.setPixel(id,0,0,[0,0,0,0]);next.commit();
  expect([...await renderFrozenArtwork(fixed)]).toEqual([20,30,40,255,11,22,33,140]);
});

it('composites only the captured occupied blocks at odd edges, matching materialized source-over',async()=>{
  const width=1041,height=773,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
  const seed=doc.begin('snapshot'),lower=new Uint8Array(width*height*4);
  lower.set([17,240,91,230],127*4);
  lower.set([231,110,70,145],(width*768+1024)*4);
  lower.set([62,44,109,255],lower.length-4);
  seed.replaceLayerRaster(id,lower);
  const pixels=Uint8Array.from({length:32*5*4},(_,i)=>(i*67+(i>>>4))&255);
  const top=seed.addRasterSnapshotAbove(id,{x:width-32,y:height-5,width:32,height:5,pixels},'Overlay');
  seed.setLayerOpacity(top,.61);
  seed.commit();
  const fixed=captureExport(doc);
  const expected=await renderFrozenArtwork({...fixed,basePixels:fixed.basePixels!.map(({surfaceId,pixels})=>({surfaceId,pixels}))});
  const edit=doc.begin('later');
  edit.replaceLayerRaster(id,new Uint8Array(lower.length));edit.commit();
  const read=vi.spyOn(doc,'readBaseRasterPixels');
  const actual=await renderFrozenArtwork(fixed);
  expect(read).not.toHaveBeenCalled();
  expect(actual.every((v,i)=>v===expected[i])).toBe(true);
});

it('exports full and offset selections with exact alpha and leaves the mask intact',async()=>{
  const width=13,height=11,doc=new CoreDocument({width,height}),seed=doc.begin('snapshot');
  seed.replaceLayerRaster(doc.defaultRasterLayerId,Uint8Array.from({length:width*height*4},(_,i)=>(i*73)&255));
  seed.commit();
  const fixed=captureExport(doc),source=await renderFrozenArtwork(fixed);
  vi.stubGlobal('createImageBitmap',async(blob:Blob)=>{
    const view=new DataView(await blob.slice(0,24).arrayBuffer());
    return {width:view.getUint32(16),height:view.getUint32(20),close(){}};
  });
  try{
    for(const bounds of [{x:0,y:0,width,height},{x:3,y:1,width:7,height:9}]){
      const alpha=new Uint8Array(width*height),selection={width,height,alpha};
      for(let y=bounds.y;y<bounds.y+bounds.height;y++){
        const start=y*width+bounds.x;
        alpha.fill(173,start,start+bounds.width);
        alpha.set([0,255,1,127],start+1);
      }
      const before=alpha.slice();
      const expected=maskImage(cropCanvas(source,width,height,bounds.x,bounds.y,bounds.width,bounds.height),cropSelectionMask(selection,bounds));
      const encoded=await encodePng(expected,bounds.width,bounds.height);
      const actual=await exportImage(fixed,'png',.9,{selection});
      expect(new Uint8Array(await actual.blob.arrayBuffer())).toEqual(new Uint8Array(await encoded.arrayBuffer()));
      expect(alpha).toEqual(before);
    }
  }finally{vi.unstubAllGlobals();}
});

it('matches the general source-over path on offset views and every source/destination alpha pair',()=>{
  const source=new Uint8Array(256*256*4),a=new Uint8ClampedArray(source.length);
  for(let i=0;i<65536;i++){
    source.set([i%171,77,201,i&255],i*4);
    a.set([232,63,i%203,i>>>8],i*4);
  }
  const unaligned=new Uint8Array(source.length+1).subarray(1),b=a.slice();unaligned.set(source);
  compositeLayer(a,source);compositeLayer(b,unaligned);
  expect(a.every((v,i)=>v===b[i])).toBe(true);
});
