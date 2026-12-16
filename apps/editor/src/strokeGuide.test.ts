import {describe,expect,it} from 'vitest';
import {DEFAULT_GUIDE_SETTINGS,lockStraightGuide,normalizeGuideSettings,snapToStraightGuide,straightHeading} from './strokeGuide';

describe('BRU-010 straight ruler',()=>{
 it('snaps to a horizontal document-space line through the pen-down point',()=>{
  const guide=lockStraightGuide({x:50,y:70},{...DEFAULT_GUIDE_SETTINGS,enabled:true},false)!;
  expect(snapToStraightGuide({x:90,y:110},guide)).toEqual({x:90,y:70});
 });
 it('uses a fixed angle independently of view zoom',()=>{
  const guide=lockStraightGuide({x:10,y:10},{enabled:true,angle:90,strength:1,applyEraser:true},true)!;
  const result=snapToStraightGuide({x:30,y:50},guide);
  expect(result.x).toBeCloseTo(10,9);expect(result.y).toBeCloseTo(50,9);
 });
 it('supports partial snapping and keeps frozen settings for an active stroke',()=>{
  const settings={enabled:true,angle:0,strength:0.5,applyEraser:false};
  const guide=lockStraightGuide({x:0,y:0},settings,false)!;
  settings.strength=0;
  expect(snapToStraightGuide({x:8,y:8},guide)).toEqual({x:8,y:4});
 });
 it('does not change normal drawing, bypassed strokes or unselected eraser strokes',()=>{
  const settings={...DEFAULT_GUIDE_SETTINGS,enabled:true};
  expect(lockStraightGuide({x:0,y:0},settings,true)).toBeNull();
  expect(lockStraightGuide({x:0,y:0},settings,false,true)).toBeNull();
  expect(lockStraightGuide({x:0,y:0},DEFAULT_GUIDE_SETTINGS,false)).toBeNull();
 });
 it('normalizes angle and invalid controls',()=>{
  expect(normalizeGuideSettings({enabled:true,angle:-90,strength:2,applyEraser:true})).toEqual({enabled:true,angle:270,strength:1,applyEraser:true});
 });
});

describe('straight direction mode',()=>{
 it('keeps a free angle and only snaps near a standard diagonal in snap mode',()=>{
  expect(straightHeading(100,5,'free')).toBeCloseTo(Math.atan2(5,100));
  expect(straightHeading(100,5,'snap')).toBe(0);
  expect(straightHeading(100,100,'snap')).toBeCloseTo(Math.PI/4);
  expect(straightHeading(100,35,'snap')).toBeCloseTo(Math.atan2(35,100));
 });
 it('preserves saved direction preference',()=>{
  expect(normalizeGuideSettings({kind:'straight',directionMode:'free'}).directionMode).toBe('free');
  expect(normalizeGuideSettings({kind:'straight',directionMode:'snap'}).directionMode).toBe('snap');
 });
});
