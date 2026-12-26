import {expect,it} from 'vitest';
import {LayerInks,otherInks,depositsColor} from './layerInks';
import {rgb} from './model';

it('keeps per-work targets separate, ordered and bounded, including a later return to a layer',()=>{
 const inks=new LayerInks(),a={},b={};
 const colors=Array.from({length:6},(_,i)=>rgb(i/6,.5,0));
 for(const c of colors)inks.remember(a,'hair',c);
 inks.remember(a,'paper',colors[0]!);inks.remember(b,'hair',colors[1]!);
 inks.remember(a,'hair',colors[3]!);
 expect(inks.read(a,'paper')).toEqual([colors[0]]);
 expect(inks.read(b,'hair')).toEqual([colors[1]]);
 expect(inks.read(a,'hair')).toEqual([colors[3],colors[5],colors[4],colors[2]]);
 expect(inks.read(b,'paper')).toEqual([]);
 inks.clear();
 expect(inks.read(a,'hair')).toEqual([]);expect(inks.read(b,'hair')).toEqual([]);
});
it('fills the strip with distinct colours without overwriting the source values',()=>{
 const black=rgb(0,0,0),red=rgb(1,0,0),blue=rgb(0,0,1),green=rgb(0,1,0);
 expect(otherInks(black,red,[red,black,green,green,blue])).toEqual([green,blue]);
});
it('does not log paint that cannot be deposited',()=>{
 expect(depositsColor({mode:'water',pigment:0,pigmentInput:0})).toBe(false);
 expect(depositsColor({mode:'water',pigment:0,pigmentSpeed:-.2})).toBe(true);
 expect(depositsColor({mode:'blur',pigment:.5})).toBe(false);
});
