import {expect,it} from 'vitest';
import {luminanceContrast} from '../color/harmony';
import {fromHex,rgbToHsl} from '../color/model';
import {accentMark} from './accentContrast';

const colors=['#F5A000','#3478F6','#16A376','#8758E8','#E05275','#363636',
  '#000000','#FFFFFF','#ffff00','#0000ff','#888888','#fdf5f4'];

it('keeps solid marks legible against neutral panels, selected rows and tools',()=>{
  for(const dark of [false,true]){
    const surfaces=dark?['#303133','#393a3c','#48494c','#515256']:['#ffffff','#f7f7f8','#e2e3e5','#dedfe1'];
    for(const color of colors){
      const mark=accentMark(color,dark);
      for(const surface of surfaces)
        expect(luminanceContrast(fromHex(mark)!,fromHex(surface)!)).toBeGreaterThanOrEqual(3);
      expect(accentMark(mark,dark)).toBe(mark);
    }
  }
});

it('keeps legible colors unchanged and preserves vivid amber and neutral grays',()=>{
  expect(accentMark('#363636',false)).toBe('#363636');
  expect(accentMark('#F5A000',true)).toBe('#F5A000');
  const amber=rgbToHsl(fromHex(accentMark('#F5A000',false))!);
  expect(amber.s).toBeCloseTo(1);
  expect(Math.abs(amber.h-rgbToHsl(fromHex('#F5A000')!).h)).toBeLessThan(1);
  for(const dark of [false,true]){
    for(const gray of ['#000000','#FFFFFF','#363636'])
      expect(rgbToHsl(fromHex(accentMark(gray,dark))!).s).toBe(0);
  }
});
