import {it,expect} from 'vitest';
import {initialTransform} from './geometry';
import {directTouch} from './directTouch';
import {pasteOver} from '../selection/pasteOver';

const corners=[{x:0,y:0},{x:4,y:0},{x:4,y:4},{x:0,y:4},{x:2,y:-30}];
function start(){
  const commits:(typeof initialTransform)[]=[];
  const touch=directTouch({...initialTransform,cx:2,cy:2},corners,1,
    ()=>{throw Error('unexpected handle');},t=>t,(t,finish)=>{if(finish)commits.push(t);return corners;});
  return {touch,commits};
}
it('keeps a 4px target under the original finger while rotating and scaling around it',()=>{
  const {touch,commits}=start();
  expect(touch.begin(1,{x:2,y:2})).toBe(true);
  expect(touch.begin(2,{x:102,y:2})).toBe(true);
  touch.move(2,{x:2,y:202});
  touch.end(2,false);expect(commits).toHaveLength(0);
  touch.move(1,{x:29,y:8});touch.end(1,false);
  expect(commits).toHaveLength(1);
  expect(commits[0]).toMatchObject({sx:2,sy:2,angle:90,dy:6});
  expect(commits[0]!.dx).toBeCloseTo(27,10);
});
it('keeps the newest point for each contact and flushes before a rebase or release',()=>{
  const {touch,commits}=start();
  touch.begin(1,{x:2,y:2});
  for(let x=3;x<=30;x++)touch.track(1,{x,y:2});
  touch.begin(2,{x:70,y:2});
  touch.track(2,{x:90,y:2});touch.track(1,{x:10,y:2});
  expect(touch.flush()).toBe(corners);
  expect(touch.flush()).toBeUndefined();
  touch.end(2,false);
  touch.track(1,{x:12,y:10});
  touch.end(1,false);
  expect(commits).toHaveLength(1);
  expect(commits[0]).toMatchObject({sx:2,sy:2,angle:0,dx:10,dy:8});
});
it('rejects outside starts and leaves short taps and cancellations uncommitted',()=>{
  const {touch,commits}=start();
  expect(touch.begin(1,{x:75,y:44})).toBe(false);
  touch.begin(1,{x:2,y:2});touch.begin(2,{x:30,y:80});touch.move(2,{x:32,y:82});
  touch.end(2,false);touch.end(1,false);
  touch.begin(1,{x:2,y:2});touch.move(1,{x:62,y:62});touch.end(1,true);
  expect(commits).toHaveLength(0);
});
it('releases all contacts and the pending pose on window blur',()=>{
  const {touch,commits}=start();
  touch.begin(1,{x:2,y:2});touch.begin(2,{x:30,y:80});
  touch.track(2,{x:130,y:80});
  touch.cancelAll();
  expect(touch.active()).toBe(false);
  expect(touch.flush()).toBeUndefined();
  touch.end(2,false);touch.end(1,false);
  touch.begin(3,{x:2,y:2});touch.track(3,{x:27,y:2});touch.end(3,false);
  expect(commits).toHaveLength(1);
  expect(commits[0]).toMatchObject({sx:1,sy:1,angle:0,dx:25,dy:0});
});
it('preserves background pixels when the pasted image moves',()=>{
  const base=new Uint8Array([0,0,255,255,1,2,3,255]);
  expect([...pasteOver(new Uint8ClampedArray([255,0,0,128,0,0,0,0]),base,2,1)])
    .toEqual([128,0,127,255,1,2,3,255]);
  expect([...pasteOver(new Uint8ClampedArray([0,0,0,0,255,0,0,255]),base,2,1)])
    .toEqual([0,0,255,255,255,0,0,255]);
});

it('includes displacement reported only on release before handing off a pinch',()=>{
  const {touch,commits}=start();
  touch.begin(1,{x:2,y:2});
  touch.begin(2,{x:102,y:2});
  expect(touch.end(2,false,{x:202,y:2})).toBe(corners);
  expect(commits).toHaveLength(0);
  touch.end(1,false,{x:32,y:7});
  expect(commits).toHaveLength(1);
  expect(commits[0]).toMatchObject({sx:2,sy:2,angle:0,dx:30,dy:5});
  touch.begin(3,{x:2,y:2});
  touch.end(3,true,{x:202,y:2});
  expect(commits).toHaveLength(1);
});
