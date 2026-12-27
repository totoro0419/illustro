// WebAssembly backend for broad WetRaster stamps. See rebuild.mjs.
// No imports, fast-math or reduced precision. Each call borrows at most
// 704 KiB for a halo ring shared by all brushes. The caller owns all persistent pixels.
typedef unsigned char byte;
typedef unsigned int uint;
typedef int ints __attribute__((vector_size(16)));
typedef double color __attribute__((vector_size(32)));

// 256 rows cover the entire diameter, the entering row and the leaving
// row at the maximum supported radius. Use the low 8 bits as the slot.
enum {WIDTH=512, ROWS=256};
uint source[WIDTH*ROWS];
byte present[WIDTH*ROWS];
color row[WIDTH];
static ints sum[WIDTH],delta[WIDTH];
static int mass[WIDTH],change[WIDTH];

// Widen two neighbouring RGBA pixels per load. Each premultiplied
// channel is at most 65025, so the first multiply fits in eight lanes.
typedef byte pair8 __attribute__((vector_size(8),aligned(4),may_alias));
typedef unsigned short pair16 __attribute__((vector_size(16)));
typedef struct {ints pixel[2];} Pair;
static inline Pair unpack(int index){
  const pair16 p=__builtin_convertvector(*(const pair8*)&source[index],pair16);
  const pair16 alpha=__builtin_shufflevector(p,p,3,3,3,3,7,7,7,7);
  const pair16 rgba=__builtin_shufflevector(p,(pair16){1},0,1,2,8,4,5,6,8)*alpha;
  return (Pair){{__builtin_convertvector(__builtin_shufflevector(rgba,rgba,0,1,2,3),ints),
    __builtin_convertvector(__builtin_shufflevector(rgba,rgba,4,5,6,7),ints)}};
}
// Integer vertical convolution. The first difference of the tent has
// one step at each end and a double step at the centre. All four channels
// fit in a signed lane for radii through 120, even at a double step.
void prepare(int width,int r,int clipped){
  for(int i=0;i<width;i++){
    sum[i]=delta[i]=(ints){0};
    mass[i]=change[i]=0;
  }
  for(int y=0;y<=2*r;y++){
    const int weight=r+1-__builtin_abs(y-r),sign=y<r?-1:1;
    for(int x=0;x<width;x+=2){
      const int i=y*width+x;
      const Pair pair=unpack(i);
      for(int k=0;k<2;k++){
        sum[x+k]+=weight*pair.pixel[k];delta[x+k]+=sign*pair.pixel[k];
        if(clipped){mass[x+k]+=weight*present[i+k];change[x+k]+=sign*present[i+k];}
      }
    }
  }
}
void blur(int y,int width,int r,int clipped){
  if(y)for(int x=0;x<width;x+=2){
    const int enter=((y+2*r)&255)*width+x,centre=((y+r-1)&255)*width+x,exit=((y-2)&255)*width+x;
    const Pair tail=unpack(enter),mid=unpack(centre),head=y>1?unpack(exit):(Pair){0};
    for(int k=0;k<2;k++){
      sum[x+k]+=(delta[x+k]+=tail.pixel[k]-2*mid.pixel[k]+head.pixel[k]);
      if(clipped)mass[x+k]+=(change[x+k]+=present[enter+k]-2*present[centre+k]+(y>1?present[exit+k]:0));
    }
  }
  // The second pass can exceed a 32-bit integer. Use exact doubles until
  // the final normalization, including canvas edges and missing neighbours.
  const int step=r+1,full=step*step*step*step;
  const double factor=1/(255.0*full);
  color d={0},value={0};
  int dm=0,total=0;
  for(int i=0;i<width;i++){
    ints t=sum[i];
    if(i>=step)t-=2*sum[i-step];
    if(i>=2*step)t+=sum[i-2*step];
    value+=(d+=__builtin_convertvector(t,color));
    if(clipped){
      dm+=mass[i]-(i>=step?2*mass[i-step]:0)+(i>=2*step?mass[i-2*step]:0);
      total+=dm;
    }
    if(i>=2*r)row[i-2*r]=value*(clipped?(total?1/(255.0*total):0):factor);
  }
}

#include <wasm_simd128.h>
typedef double pair __attribute__((vector_size(16)));
// Textured, flat oil brushes. Each lane follows one pixel through the
// same arithmetic as WetRaster.oilRow, including its half-byte guards.
// Colour and paper stay in f64. Only coordinates and RGBA are integers.
uint paint[WIDTH];
double paper[WIDTH],strand[201],carried[48*4];
static struct {
  int count;
  double cx,cy,tx,ty,ir,iu,spread,groove,strength,grain,pigment,absorb,thickness,red,green,blue;
} tip;
void configure(int count,double cx,double cy,double tx,double ty,double ir,double iu,double spread,double groove,
    double strength,double grain,double pigment,double absorb,double thickness,double red,double green,double blue){
  tip=(typeof(tip)){count,cx,cy,tx,ty,ir,iu,spread,groove,strength,grain,pigment,absorb,thickness,red,green,blue};
}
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
static inline pair sample(int a,int b){
  return (pair){carried[a],carried[b]};
}
static inline pair bristles(pair index){
  const ints k=(ints)wasm_i32x4_trunc_sat_f64x2_zero(wasm_f64x2_floor((v128_t)index));
  return (pair){strand[100+k[0]],strand[100+k[1]]};
}
int draw(int start,int y,int n){
  const double py=y+.5-tip.cy;
  int first=n,last=0;
  for(int i=0;i<n;i+=2){
    const double x=start+i;
    const pair px=(pair){x+.5,x+1.5}-tip.cx;
    const pair u=(px*tip.tx+py*tip.ty)*tip.iu,v0=(py*tip.tx-px*tip.ty)*tip.ir;
    const pair norm=u*u*u*u+v0*v0*v0*v0;
    const v128_t inside=(v128_t)(norm<1.0);
    if(!wasm_v128_any_true(inside))continue;
    const pair distance=(pair)wasm_f64x2_sqrt(wasm_f64x2_sqrt((v128_t)norm));
    // A pair can straddle the tip. Keep the excluded lane within
    // both lookup tables even though it will never be written.
    const pair v=mask(v0,inside),pos=v*tip.spread;
    const pair hair=bristles(pos),relief=hair-bristles(pos-1.0);
    const pair bristle=1.0-tip.groove*(1.0-hair*hair);
    const pair strength=(pair)wasm_f64x2_pmin(wasm_f64x2_splat(1),(v128_t)((1.0-distance)/.6));
    const pair weight=tip.strength*strength*bristle;
    const pair noise=(pair)wasm_v128_load(&paper[i]);
    const pair dye=tip.pigment*((1-tip.grain)+tip.grain*noise);
    const pair amount=weight*(.65*(1.0-(tip.grain*tip.absorb)*(1.0-noise)));
    const pair light=tip.thickness*(.22*relief+.19*(.45-distance));
    const pair tint=1.0-(pair)wasm_f64x2_abs((v128_t)light);
    const pair white=(pair)wasm_f64x2_pmax(wasm_f64x2_splat(0),(v128_t)light)*255.0;
    const ints slots=(ints)wasm_i32x4_trunc_sat_f64x2_zero((v128_t)((v+1.0)*.5*(double)tip.count));
    const int a=(slots[0]<tip.count?slots[0]:tip.count-1)*4,b=(slots[1]<tip.count?slots[1]:tip.count-1)*4;
    const pair red=sample(a,b)*(1.0-dye)+(tip.red*tint+white)*dye;
    const pair green=sample(a+1,b+1)*(1.0-dye)+(tip.green*tint+white)*dye;
    const pair blue=sample(a+2,b+2)*(1.0-dye)+(tip.blue*tint+white)*dye;
    const pair alpha=sample(a+3,b+3)*(1.0-dye)+dye;
    const ints old=(ints)wasm_v128_load64_zero(&paint[i]);
    const pair base=component(old,24)/255.0*(1.0-amount*alpha);
    const pair next=base+alpha*amount;
    const pair ratio=mask(1.0/next,(v128_t)((next*255.0)>=.5));
    const ints oa=rounded(next*255.0),or=rounded((component(old,0)*base+red*amount)*ratio);
    const ints og=rounded((component(old,8)*base+green*amount)*ratio);
    const ints ob=rounded((component(old,16)*base+blue*amount)*ratio);
    const ints word=or|(og<<8)|(ob<<16)|(ints)wasm_i32x4_shl((v128_t)oa,24);
    const v128_t active=wasm_v128_and(inside,(v128_t)(weight>0.0));
    uint changed=wasm_i32x4_bitmask((v128_t)(old!=word))&wasm_i64x2_bitmask(active);
    // The staging row has even capacity. Ignore the spare lane on
    // an odd final pair, both for writes and for reported damage.
    if(i+1>=n)changed&=1;
    if(!changed)continue;
    if(changed&1)paint[i]=word[0];
    if(changed&2)paint[i+1]=word[1];
    if(first==n)first=i+!(changed&1);
    last=i+(changed>>1);
  }
  // Inclusive offsets of the changed span in this page row.
  return first==n?-1:first|(last<<16);
}
