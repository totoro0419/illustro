import {it,expect} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {ReturnTarget} from './returnTarget';

it('returns to the other paint layer, forgets removed targets and separates works',()=>{
 const d=new CoreDocument({width:640,height:640}),state=new ReturnTarget();
 const a=d.defaultRasterLayerId,b=d.addRasterLayerAbove(a).layerId;
 expect(state.update(d,a)).toBeUndefined();
 expect(state.update(d,b)?.id).toBe(a);
 expect(state.update(d,b)?.id).toBe(a);
 expect(state.update(d,a)?.id).toBe(b);
 d.undo();expect(state.update(d,a)).toBeUndefined();
 d.redo();expect(state.update(d,a)).toBeUndefined();
 expect(state.update(d,b)?.id).toBe(a);
 const other=new CoreDocument({width:640,height:640});
 expect(state.update(other,other.defaultRasterLayerId)).toBeUndefined();
});
