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
