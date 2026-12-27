// A single 256-square destination and its cropped source. All coordinates
// stay in document space until the final checked texel address.
typedef unsigned Pixel;
Pixel input[512*512],output[256*256];
double params[64*17];
static double opacity[256];
static int miss;

void init(void){
  for(int i=0;i<256;i++)opacity[i]=i/255.;
}

static inline unsigned nearest(double v){
  // Spacing is exactly one and the low word holds the even-rounded byte.
  return ((union { double value; unsigned low; }){.value=v+6755399441055744.}).low;
}
#define CHANNEL(x,k) ((int)(((x)>>((k)*8))&255))
#define MIX(a,b,c,d) (((a)*mx+(b)*fx)*my+((c)*mx+(d)*fx)*fy)

static inline __attribute__((always_inline)) Pixel sample(double x,double y,int left,int top,int stride,int rows){
  int ix=(int)nearest(__builtin_floor(x-.5));
  int iy=(int)nearest(__builtin_floor(y-.5));
  unsigned u=(unsigned)ix-left,v=(unsigned)iy-top;
  if(u>=(unsigned)stride-1||v>=(unsigned)rows-1){
    miss=1;
    return 0;
  }
  int p=v*stride+u;
  Pixel a=input[p],b=input[p+1],c=input[p+stride],d=input[p+stride+1];
  if(a==b&&a==c&&a==d)return a>>24?a:0;
  double fx=x-ix-.5,fy=y-iy-.5,mx=1-fx,my=1-fy;
  if((a&b&c&d)>>24==255){
    Pixel value=0xff000000;
    #pragma unroll
    for(int k=0;k<3;k++)
      value|=nearest(MIX(CHANNEL(a,k),CHANNEL(b,k),CHANNEL(c,k),CHANNEL(d,k)))<<(k*8);
    return value;
  }
  double aa=opacity[a>>24],ab=opacity[b>>24],ac=opacity[c>>24],ad=opacity[d>>24];
  double alpha=MIX(aa,ab,ac,ad);
  if(!alpha)return 0;
  Pixel value=nearest(alpha*255)<<24;
  #pragma unroll
  for(int k=0;k<3;k++)
    value|=nearest(MIX(CHANNEL(a,k)*aa,CHANNEL(b,k)*ab,CHANNEL(c,k)*ac,CHANNEL(d,k)*ad)/alpha)<<(k*8);
  return value;
}

// Clip a row conservatively to each triangle half-plane. Leave a pixel
// on either side for rounding; near-horizontal edges use the old tests.
static inline void clip(double origin,double d,double q,double *lo,double *hi){
  if(d>.01){
    double x=origin+q/d-1;
    if(x>*lo)*lo=x;
  }else if(d<-.01){
    double x=origin+q/d+2;
    if(x<*hi)*hi=x;
  }
}

int warp(int x,int y,int w,int h,int left,int top,int stride,int rows,int count){
  miss=0;
  if(count<0){
    // Negative counts select a four-corner transform. The inverse is
    // evaluated in the same order and precision as quadrilateral.ts.
    const double *m=params;
    for(int j=0;j<h;j++){
      double py=y+j+.5;
      if(py<m[10]||py>m[12])continue;
      for(int i=0;i<w;i++){
        double px=x+i+.5;
        if(px<m[9]||px>m[11])continue;
        double u=.5,v=.5;
        if(count==-1){
          double d=m[6]*px+m[7]*py+m[8];
          if(__builtin_fabs(d)<1e-10)continue;
          u=(m[0]*px+m[1]*py+m[2])/d;
          v=(m[3]*px+m[4]*py+m[5])/d;
        }else{
          int found=0;
          for(int n=0;n<14;n++){
            double ex=m[0]+m[2]*u+m[4]*v+m[6]*u*v-px;
            double ey=m[1]+m[3]*u+m[5]*v+m[7]*u*v-py;
            if(__builtin_fabs(ex)+__builtin_fabs(ey)<1e-6){found=1;break;}
            double ux=m[2]+m[6]*v,uy=m[3]+m[7]*v,vx=m[4]+m[6]*u,vy=m[5]+m[7]*u;
            double det=ux*vy-uy*vx;
            if(__builtin_fabs(det)<1e-10)break;
            u-=(ex*vy-ey*vx)/det;
            v-=(ux*ey-uy*ex)/det;
          }
          if(!found)continue;
        }
        double a=m[13]+u*m[15],b=m[14]+v*m[16];
        if(a>-.5&&a<m[17]+.5&&b>-.5&&b<m[18]+.5)
          output[j*256+i]=sample(a,b,left,top,stride,rows);
      }
    }
  }
  if(!count){
    const double cx=params[0],cy=params[1],dx=params[2],dy=params[3];
    const double sx=params[4],sy=params[5],cos=params[6],sin=params[7],shear=params[8];
    for(int j=0;j<h;j++){
      double b=y+j+.5-cy-dy;
      for(int i=0;i<w;i++){
        double a=x+i+.5-cx-dx;
        double v=(-a*sin+b*cos)/sy,u=(a*cos+b*sin-shear*v)/sx;
        output[j*256+i]=sample(u+cx,v+cy,left,top,stride,rows);
      }
    }
  }
  // The scalar lookup accepts the first matching candidate. Draw in the
  // reverse order so even tolerance ties on shared edges pick that pixel.
  for(int k=count-1;k>=0;k--){
    const double *p=params+k*17;
    const double ax=p[0],ay=p[1],bx=p[2],by=p[3],cx=p[4],cy=p[5],area=__builtin_fabs(p[6]);
    const int exact=p[6]<0;
    const int x0=p[13],x1=p[14],y0=p[15],y1=p[16];
    for(int j=y0;j<y1;j++){
      double dy=j+.5-ay,uc=dy*cx,vc=bx*dy;
      double lo=x0,hi=x1;
      clip(ax-.5,cy,uc-1e-8*area,&lo,&hi);
      clip(ax-.5,-by,-vc-1e-8*area,&lo,&hi);
      clip(ax-.5,by-cy,vc-uc-(1+1e-8)*area,&lo,&hi);
      if(lo>=hi)continue;
      for(int i=(int)lo;i<(int)hi;i++){
        double dx=i+.5-ax,u=(dx*cy-uc)/area,v=(vc-by*dx)/area,z=1-u-v;
        if(u< -1e-8||v< -1e-8||z< -1e-8)continue;
        // For an unchanged grid cell, barycentric roundoff is many
        // orders below half a byte even at alpha=1. A zero-alpha centre
        // may acquire hidden RGB from an adjacent texel, so resample it.
        if(exact&&(unsigned)(i-left)<(unsigned)stride&&(unsigned)(j-top)<(unsigned)rows){
          Pixel color=input[(j-top)*stride+i-left];
          if(color>>24){output[(j-y)*256+i-x]=color;continue;}
        }
        double a=p[7]*z+p[9]*u+p[11]*v,b=p[8]*z+p[10]*u+p[12]*v;
        output[(j-y)*256+i-x]=sample(a,b,left,top,stride,rows);
      }
    }
  }
  return miss;
}
