import {expect,it} from 'vitest';
import {wetPatchTiles,wetPreviewTiles} from './edit';
import {WetPath} from './dynamics';
import {WetRaster} from './raster';
import {wetPresets} from './presets';

it('uploads only changed display tiles, including clipped edges and cross-tile strokes',()=>{
  const area={x:256,y:512,width:183,height:211};
  const settings={...wetPresets[0]!.settings,size:23,color:[188,115,34]};
  const source=new Uint8ClampedArray(area.width*area.height*4);
  const ink=WetRaster.preview(settings,false,area,source.slice(),source,null,false);
  const points=[{x:282,y:554},{x:388,y:645},{x:437,y:720},{x:281,y:703}];
  const shown=new Map<string,Uint8Array>();
  let sent=0,full=0;
  for(const batch of new WetPath(settings).batches(points,true))for(const dab of batch.dabs){
    ink.stamp(dab);
    const changed=ink.damage();
    if(!changed)continue;
    const pixels=ink.pixels();
    for(const {key,pixels:tile} of wetPreviewTiles(area,pixels,shown.size?changed:undefined)){
      shown.set(key,tile);sent++;
    }
    const reference=wetPatchTiles(area,pixels).tiles;
    full+=reference.length;
    expect(reference.length).toBe(4);
    for(const {key,pixels:expected} of reference){
      const actual=shown.get(key)!;
      for(let i=0;i<expected.length;i++)if(actual[i]!==expected[i])throw Error('stale preview '+key+' at '+i);
    }
  }
  expect(full).toBeGreaterThan(100);
  expect(sent).toBeLessThan(full/2);
});
