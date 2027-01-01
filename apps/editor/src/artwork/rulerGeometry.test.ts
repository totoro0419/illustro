import {expect,it} from 'vitest';
import {CoreDocument,validateArtworkGuides,type ArtworkGuide} from '@illustro/core';
import {axes,dragRuler,handles} from './rulerGeometry';
import {lockArtworkGuide,snapToStraightGuide} from '../strokeGuide';
const zero={x:0,y:0};
const g:ArtworkGuide={id:'test',name:'定規',kind:'straight',origin:zero,angle:0,
  vanishing:[zero,zero],rx:100,ry:70,spacing:30,strength:1,range:24,enabled:true,locked:false,applyEraser:false,activeAxis:0};
const at=(degrees:number)=>({x:96*Math.cos(degrees*Math.PI/180),y:96*Math.sin(degrees*Math.PI/180)});
it('keeps grab offset and a screen-size rotation lever',()=>{
  expect(dragRuler(g,0,{x:7,y:-2},1)({x:14,y:4}).next.origin).toEqual({x:7,y:6});
  expect(handles(g,4)[1]!.x*4).toBe(96);
});
it('locks through the first point, including far from the guide',()=>{
  for(const kind of ['straight','parallel'] as const){
    const lock=lockArtworkGuide({x:10,y:350},[{...g,kind}],false,null)!;
    expect(snapToStraightGuide({x:4,y:0},lock.guide)).toEqual({x:4,y:350});
  }
});
it('enters, holds and releases a diagonal',()=>{
  const drag=dragRuler(g,1,at(0),1);
  expect([42,51,54].map(d=>drag(at(d)).snapped)).toEqual([true,true,false]);
});
it('snaps and releases a circle',()=>{
  const drag=dragRuler({...g,kind:'ellipse'},2,{x:0,y:70},1);
  expect([97,107,111].map(y=>drag({x:0,y}).next.ry)).toEqual([100,100,111]);
});
it('locks the third isometric axis, then releases and snaps to rectangular',()=>{
  const drag=dragRuler({...g,kind:'grid'},2,at(90),1);
  const iso=drag(at(62)).next;
  expect(axes(iso)).toHaveLength(3);
  const locked=lockArtworkGuide(zero,[iso],false,null,at(-57))!.guide;
  expect(locked.angle).toBeCloseTo(-Math.PI/3);
  expect(snapToStraightGuide(at(30),locked).x).toBeCloseTo(0);
  expect([67,72,87,96,101].map(d=>drag(at(d)).snapped)).toEqual([true,false,true,true,false]);
});
it('round trips old guides and new style fields without altering originals',()=>{
  const list=[g,{...g,id:'2',kind:'grid',gridAngle:77,color:'#359ace',opacity:.35}];
  expect(validateArtworkGuides(JSON.parse(JSON.stringify(list)))).toEqual(list);
  const doc=new CoreDocument({width:64,height:64,artworkGuides:validateArtworkGuides(list)});
  const snapshot=doc.capturePersistenceSnapshot();
  const reopened=CoreDocument.restore({snapshot,blockPayloads:doc.persistenceBlockPayloads(snapshot)});
  expect(reopened.root.artworkGuides).toEqual(list);
});
it('sets a fresh radius at pen down, then holds it throughout each circle',()=>{
  const circle={...g,kind:'circle' as const,range:1};
  for(const r of [30,180]){
    const locked=lockArtworkGuide({x:r,y:0},[circle],false,null)!.guide;
    expect(snapToStraightGuide({x:0,y:50},locked).y).toBeCloseTo(r);
  }
  expect(circle.rx).toBe(100);
});
it('keeps a tilted ellipse through the start with the saved aspect',()=>{
  const ellipse={...g,kind:'ellipse' as const,angle:90,origin:{x:30,y:50}};
  const start={x:-54,y:210};
  const locked=lockArtworkGuide(start,[ellipse],false,null)!.guide;
  expect(locked.ellipse!.rx).toBeCloseTo(200);
  expect(locked.ellipse!.ry).toBeCloseTo(140);
  expect(snapToStraightGuide(start,locked).x).toBeCloseTo(start.x);
  expect(snapToStraightGuide(start,locked).y).toBeCloseTo(start.y);
});
