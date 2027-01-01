import {it,expect} from 'vitest';
import {trailPoints} from './trail';
it('retains the final point for taps',()=>{
 expect(trailPoints([{x:3,y:2},{x:5,y:3}],2)).toEqual([{x:5,y:3}]);
});
it('spaces colors equally along turns, including duplicate points',()=>{
 expect(trailPoints([{x:0,y:0},{x:0,y:0},{x:33,y:0},{x:36,y:0},{x:36,y:36}],1))
 .toEqual([{x:0,y:0},{x:36,y:0},{x:36,y:36}]);
});
