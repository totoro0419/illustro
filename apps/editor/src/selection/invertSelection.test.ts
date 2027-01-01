import {describe,expect,it} from 'vitest';
import {boundsOfSelection,fullSelection,invertSelection} from './mask';

describe('選択範囲の反転',()=>{
  it('keeps an empty mask distinct from clearing a selection and preserves the undo source',()=>{
    const all=fullSelection(4,3);
    const empty=invertSelection(all);
    expect(boundsOfSelection(empty)).toBeNull();
    expect(empty.alpha).toEqual(new Uint8Array(12));
    expect(all.alpha).toEqual(new Uint8Array(12).fill(255));
    expect(invertSelection(empty)).toEqual(all);
  });
  it('complements partial coverage including feathered edges without modifying history',()=>{
    const original={width:3,height:2,alpha:Uint8Array.of(255,0,1,127,128,254)};
    const inverse=invertSelection(original);
    expect([...inverse.alpha]).toEqual([0,255,254,128,127,1]);
    expect([...original.alpha]).toEqual([255,0,1,127,128,254]);
    expect(invertSelection(inverse)).toEqual(original);
  });
});
