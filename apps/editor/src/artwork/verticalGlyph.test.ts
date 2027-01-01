import {describe,expect,it} from 'vitest';
import {verticalGlyphAdjustment,verticalTextUnits} from './verticalGlyph';

describe('C10-010 vertical Japanese typesetting fallback',()=>{
 it('moves Japanese punctuation towards the upper-right of the cell',()=>{
   const comma=verticalGlyphAdjustment('、',40),period=verticalGlyphAdjustment('。',40);
   for(const glyph of [comma,period]){
     expect(glyph.dx).toBeGreaterThan(0);
     expect(glyph.dy).toBeLessThan(0);
     expect(glyph.rotate).toBe(false);
   }
 });
 it('moves small Japanese kana but leaves regular kana and kanji centered',()=>{
   const small=verticalGlyphAdjustment('ゃ',24);
   expect(small.dx).toBeGreaterThan(0);
   expect(small.dy).toBeLessThan(0);
   expect(verticalGlyphAdjustment('や',24)).toEqual({dx:0,dy:0,rotate:false});
   expect(verticalGlyphAdjustment('絵',24)).toEqual({dx:0,dy:0,rotate:false});
 });
 it('rotates Latin characters, long sound marks and paired brackets',()=>{
   for(const char of ['A','6','ー','「','」','（','）']){
     expect(verticalGlyphAdjustment(char,30).rotate).toBe(true);
   }
 });
});

it('keeps UTF-16 boundaries between digits with many separately styled ranges',()=>{
  const text='😀12文34'+'あ'.repeat(80);
  const boundaries=[3,...Array.from({length:40},(_,i)=>7+2*i)];
  expect(verticalTextUnits(text,true,boundaries).slice(0,5)).toEqual(['😀','1','2','文','34']);
  expect(verticalTextUnits(text,false,boundaries)).toEqual(Array.from(text));
});
