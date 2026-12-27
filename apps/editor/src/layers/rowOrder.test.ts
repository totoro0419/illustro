import {describe,expect,it} from 'vitest';
import {nearestLayerRow} from '../ui/layerReorder';
import {singleRowMove} from './rowOrder';

describe('single-row drag in a reversed layer list',()=>{
  const stack=['a','b','c','d','e'];
  it('moves exactly one DOM row throughout the stack, including both ends',()=>{
    for(let i=0;i<stack.length;i++)for(let j=0;j<stack.length;j++){
      const next=stack.slice(),[id]=next.splice(i,1);
      next.splice(j,0,id!);
      const move=singleRowMove(stack,next);
      if(i===j){expect(move).toBeNull();continue;}
      const rows=stack.slice().reverse();
      const [row]=rows.splice(move!.from,1);
      rows.splice(move!.to,0,row!);
      expect(rows).toEqual(next.reverse());
    }
  });
  it('rejects batch moves, substitutions and size changes',()=>{
    for(const other of [['b','a','c','e','d'],['b','d','c','a','e'],['a','b','f','d','e'],['b','c','d','e'],[]])
      expect(singleRowMove(stack,other)).toBeNull();
    expect(singleRowMove([],[])).toBeNull();
  });
});

describe('dropping on rows with different heights',()=>{
  it('matches a full scan, including exact midpoints and positions outside the list',()=>{
    const rows=[20,68,151,215,288,325,401,494].map(center=>({center}));
    for(let y=-20;y<560;y+=.5){
      const expected=rows.reduce((a,b)=>Math.abs(y-a.center)<=Math.abs(y-b.center)?a:b);
      expect(nearestLayerRow(rows,y)).toBe(expected);
    }
    expect(nearestLayerRow([],35)).toBeUndefined();
  });
});
