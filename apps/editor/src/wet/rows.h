// Build the oil and water loops separately while sharing the same row
// buffers. Keep the half-byte guards and the exact arithmetic order of
// WetRaster.oilRow and blendRow in both lanes.
#pragma once
#include <wasm_simd128.h>
typedef unsigned char byte;
typedef unsigned int uint;
typedef int ints __attribute__((vector_size(16)));
typedef double color __attribute__((vector_size(32)));

// 256 rows cover the entire diameter, the entering row and the leaving
// row at the maximum supported radius. Use the low 8 bits as the slot.
enum {WIDTH=512, ROWS=256};
typedef double pair __attribute__((vector_size(16)));
extern color row[WIDTH];
extern uint paint[WIDTH];
extern double paper[WIDTH],strand[201],carried[48*4];
typedef struct {
  int count;
  double cx,cy,tx,ty,ir,iu,spread,groove,strength,grain,pigment,absorb,thickness,red,green,blue;
} Tip;
extern Tip tip;

static inline pair mask(pair value,v128_t condition){
  return (pair)wasm_v128_and((v128_t)value,condition);
}
static inline pair component(ints old,int shift){
  return (pair)wasm_f64x2_convert_low_i32x4((v128_t)((old>>shift)&255));
}
static inline ints rounded(pair values){
  const pair plus=mask(values+.5,(v128_t)(values>=.5));
  return (ints)wasm_i32x4_trunc_sat_f64x2_zero(wasm_f64x2_pmin((v128_t)plus,wasm_f64x2_splat(255)));
}
static inline pair bristles(pair index){
  const ints k=(ints)wasm_i32x4_trunc_sat_f64x2_zero(wasm_f64x2_floor((v128_t)index));
  return (pair){strand[100+k[0]],strand[100+k[1]]};
}
static inline ints mix(ints old,pair base,pair red,pair green,pair blue,pair alpha,pair amount){
  const pair next=base+alpha*amount;
  const pair ratio=mask(1.0/next,(v128_t)((next*255.0)>=.5));
  const ints oa=rounded(next*255.0),or=rounded((component(old,0)*base+red*amount)*ratio);
  const ints og=rounded((component(old,8)*base+green*amount)*ratio);
  const ints ob=rounded((component(old,16)*base+blue*amount)*ratio);
  const ints word=or|(og<<8)|(ob<<16)|(ints)wasm_i32x4_shl((v128_t)oa,24);
  return word;
}
