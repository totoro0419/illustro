import {expect,it} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {beginProjection,projectedSource} from './nativeSource';

function setup(){
  const width=1700,height=1500;
  const doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
  const above=doc.addRasterLayerAbove(id).layerId;
  const tx=doc.begin('seed');tx.setPixel(id,0,1,[20,30,40,80]);tx.commit();
  const canvas={width,height};
  const plane={x:0,y:0,step:1,canvas,color:'#fff',context:{}};
  const host={epoch:1,sequence:4,documentVersion:4,errors:[],layers:new Map(),pendingCoverage:new Map(),
    documentPresentation:{plane,dirty:new Map()},sentStyles:doc.root.rootLayerIds.map(key=>({
      surfaceKey:doc.root.getLayer(key).surface.descriptor.surfaceId,visible:true,opacity:1
    }))};
  const read=()=>projectedSource(host,doc.root.getLayer(id),width,height);
  return {doc,id,above,host,plane,canvas,read};
}

it('requires the sole layer, identity, native dimensions and the completed version',()=>{
  const {doc,id,host,plane,canvas,read}=setup();
  const finish=beginProjection(host,doc.root)!;
  expect(read()).toBeUndefined();finish();
  expect(read()).toBe(canvas);
  host.documentPresentation.dirty.set('0,0',{});
  expect(read()).toBeUndefined();
  host.documentPresentation.dirty.clear();
  host.epoch++;expect(read()).toBeUndefined();
  host.epoch--;host.sequence++;expect(read()).toBeUndefined();
  host.sequence--;plane.x=4;expect(read()).toBeUndefined();
  plane.x=0;plane.step=2;expect(read()).toBeUndefined();
  plane.step=1;expect(read()).toBe(canvas);
  const tx=doc.begin('changed');tx.setPixel(id,10,20,[1,2,3,4]);tx.commit();
  expect(read()).toBeUndefined();
});
it('excludes alternate styles, overlying pixels and superseded restores',()=>{
  const {doc,above,host,read}=setup();
  for(const attr of [{opacity:.5},{white:true},{mask:{}},{clipKey:'x'},{blend:{}},{isolation:['g']}]){
    const modified={...host,sentStyles:[{...host.sentStyles[0],...attr},host.sentStyles[1]]};
    expect(beginProjection(modified,doc.root)).toBeUndefined();
  }
  const ready=beginProjection(host,doc.root)!;
  host.sentStyles=host.sentStyles.slice();ready();
  expect(read()).toBeUndefined();
  const tx=doc.begin('above');tx.setPixel(above,10,20,[1,2,3,4]);tx.commit();
  expect(beginProjection(host,doc.root)).toBeUndefined();
});
