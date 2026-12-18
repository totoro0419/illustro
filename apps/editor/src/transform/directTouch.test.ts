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
it('rejects outside starts and leaves short taps and cancellations uncommitted',()=>{
  const {touch,commits}=start();
  expect(touch.begin(1,{x:75,y:44})).toBe(false);
  touch.begin(1,{x:2,y:2});touch.begin(2,{x:30,y:80});touch.move(2,{x:32,y:82});
  touch.end(2,false);touch.end(1,false);
  touch.begin(1,{x:2,y:2});touch.move(1,{x:62,y:62});touch.end(1,true);
  expect(commits).toHaveLength(0);
});
it('preserves background pixels when the pasted image moves',()=>{
  const base=new Uint8Array([0,0,255,255,1,2,3,255]);
  expect([...pasteOver(new Uint8ClampedArray([255,0,0,128,0,0,0,0]),base,2,1)])
    .toEqual([128,0,127,255,1,2,3,255]);
  expect([...pasteOver(new Uint8ClampedArray([0,0,0,0,255,0,0,255]),base,2,1)])
    .toEqual([0,0,255,255,255,0,0,255]);
});
