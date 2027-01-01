#include "rows.h"

// Wet edges persist across dabs. Only the current row of maximum
// coverage is staged here, separately from the final displayed colour.
unsigned short pool[WIDTH];
static struct {
  int squared,water,rim;
  double weight,flow,deposit,soak;
} washTip;
void wet(int squared,int water,int rim,double weight,double flow,double deposit,double soak){
  washTip=(typeof(washTip)){squared,water,rim,weight,flow,deposit,soak};
}
int wash(int start,int y,int n,int from,int edge){
  const double py=y+.5-tip.cy;
  const double heldR=carried[0]*washTip.weight,heldG=carried[1]*washTip.weight;
  const double heldB=carried[2]*washTip.weight,heldA=carried[3]*washTip.weight;
  const double factor=1.0-washTip.weight;
  int first=n,last=0;
  for(int i=0;i<n;i+=2){
    const double x=start+i;
    const pair px=(pair){x+.5,x+1.5}-tip.cx;
    const pair u=(px*tip.tx+py*tip.ty)*tip.iu,v=(py*tip.tx-px*tip.ty)*tip.ir;
    const pair norm=washTip.squared?u*u*u*u+v*v*v*v:u*u+v*v;
    const v128_t inside=(v128_t)(norm<1.0);
    if(!wasm_v128_any_true(inside))continue;
    pair d=(pair)wasm_f64x2_sqrt((v128_t)norm);
    if(washTip.squared)d=(pair)wasm_f64x2_sqrt((v128_t)d);
    const pair strength=(pair)wasm_f64x2_pmin(wasm_f64x2_splat(1),(v128_t)((1.0-d)/.6));
    pair weight=tip.strength*strength;
    if(tip.groove){
      const pair hair=bristles(mask(v,inside)*tip.spread);
      weight*=1.0-tip.groove*(1.0-hair*hair);
    }
    const v128_t active=wasm_v128_and(inside,(v128_t)(weight>0.0));
    uint lanes=wasm_i64x2_bitmask(active);
    if(i+1>=n)lanes&=1;
    if(!lanes)continue;

    // The separable filter already produced a row of premultiplied
    // pixels. Arrange the same channel of each neighbour in one pair.
    pair red={0},green={0},blue={0},alpha={0};
    if(from>=0){
      const color a=row[from+i],b=row[from+i+(i+1<n)];
      red=__builtin_shufflevector(a,b,0,4);
      green=__builtin_shufflevector(a,b,1,5);
      blue=__builtin_shufflevector(a,b,2,6);
      alpha=__builtin_shufflevector(a,b,3,7);
    }
    uint outline=0;
    if(washTip.water){
      const pair noise=(pair)wasm_v128_load(&paper[i]);
      const pair texture=1.0-tip.grain+tip.grain*noise;
      const pair flow=(pair)wasm_f64x2_pmin(wasm_f64x2_splat(1),(v128_t)((1.0-d)*washTip.flow));
      const pair dye=tip.pigment*texture*(flow*washTip.deposit);
      red=(red*factor+heldR)*(1.0-dye)+tip.red*dye;
      green=(green*factor+heldG)*(1.0-dye)+tip.green*dye;
      blue=(blue*factor+heldB)*(1.0-dye)+tip.blue*dye;
      alpha=(alpha*factor+heldA)*(1.0-dye)+dye;
      weight*=washTip.soak;
      if(edge){
        const ints depth=(rounded(255.0*(1.0-d))<<8)|washTip.rim;
        if((lanes&1)&&depth[0]>pool[i]){pool[i]=depth[0];outline|=1;}
        if((lanes&2)&&depth[1]>pool[i+1]){pool[i+1]=depth[1];outline|=2;}
      }
    }
    const ints old=(ints)wasm_v128_load64_zero(&paint[i]);
    const pair base=component(old,24)/255.0*(1.0-weight);
    const ints word=mix(old,base,red,green,blue,alpha,weight);
    const uint changed=outline|(wasm_i32x4_bitmask((v128_t)(old!=word))&lanes);
    if(changed&1)paint[i]=word[0];
    if(changed&2)paint[i+1]=word[1];
    if(!changed)continue;
    if(first==n)first=i+!(changed&1);
    last=i+(changed>>1);
  }
  return first==n?-1:first|(last<<16);
}
