export const kinds={round:0,ellipse:1,rect:2,bristle:3,star:4,leaf:5,mask:6};
export const grainKinds={paper:0,hatch:1,noise:2,image:3};
export const blends={normal:0,multiply:1,screen:2,erase:3};
export function brushBlendIndex(preset){
 if(preset?.__foundation?.context?.paintBehind&&preset.blend!=='erase')return preset.__alphaLocked?7:8;
 return (blends[preset?.blend??'normal']??0)+(preset?.__alphaLocked?4:0);
}
// Hard-star harmonics use algebraic cos(5θ)/sin(5θ). Transcendental GPU
// approximations otherwise magnify angular error by the brush radius.
export const glMath=`
float sat(float x){return clamp(x,0.,1.);}
float img(sampler2D t,vec2 uv,bool repeatImage){if(repeatImage)uv=fract(uv);else if(any(lessThan(uv,vec2(0)))||any(greaterThan(uv,vec2(1))))return 0.;ivec2 sz=textureSize(t,0);return texelFetch(t,min(sz-1,ivec2(floor(uv*vec2(sz)))),0).r;}
float shape(int kind,vec2 xy,vec2 r,float frame){
 if(kind==0&&r.x*r.y<.08)return 0.;
 if(kind==2||kind==3){float a=sat(.5-max(abs(xy.x)-r.x,abs(xy.y)-r.y));if(kind==3)a*=.3+.7*pow(abs(sin(xy.y/max(.35,r.y/max(1.,params[1].y))*3.141592653589793)),.5);return a;}
 if(kind==0&&r.x==r.y){float d=length(xy),h=r.x*params[1].x;if(d<=h)return 1.;return params[1].x==1.?sat(r.x+.5-d):sat((r.x+.5-d)/max(.5,r.x-h));}
 if(kind==4&&params[1].x==1.&&params[2].w<0.&&params[7].z==0.){vec2 uv=xy/r;float len=length(uv);vec2 u=uv/max(len,1e-12);float xx=u.x*u.x,yy=u.y*u.y,c5=u.x*(xx*xx-10.*xx*yy+5.*yy*yy),s5=u.y*(5.*xx*xx-10.*xx*yy+yy*yy),a=1.75*s5/max(len,1e-12),gradient=length(vec2((u.x-a*u.y)/r.x,(u.y+a*u.x)/r.y));return len>1e-12?sat(.5-(len-.65-.35*c5)/max(gradient,1e-12)):sat(.5+.3*min(r.x,r.y));}
 if(kind==1&&params[1].x==1.&&params[2].z==1.&&params[2].w<0.){float k0=length(xy/r),k1=length(xy/(r*r));return k1>1e-12?sat(.5-k0*(k0-1.)/k1):sat(.5+min(r.x,r.y));}
 float sum=0.;for(int x=0;x<2;x++)for(int y=0;y<2;y++){vec2 uv=(xy+vec2(float(x)*.5-.25,float(y)*.5-.25))/r;float d=length(uv);if(kind==6){
  vec2 st=uv/2.+.5;
  if(frame<0.){
    if(any(greaterThan(abs(uv),vec2(1.))))continue;
    if(frame<=-10.){float a=-frame-10.,n=floor(a/10000.);st.y=(mod(a,10000.)+min(.999999,st.y))/n;}
    else{if(abs(uv.x)>.06)continue;st.x=fract(-frame-2.+uv.x*.5);}
  }
  sum+=img(maskImage,st,false);
 }else if(kind==0||kind==1)sum+=d<1.?(params[1].x==1.?1.:sat((1.-d)/max(.001,1.-params[1].x))):0.;else if(kind==4)sum+=d<.65+.35*cos(atan(uv.y,uv.x)*5.)?1.:0.;else if(kind==5)sum+=abs(uv.y)<sqrt(max(0.,1.-uv.x*uv.x))*(1.-abs(uv.x)*.7)?1.:0.;}return sum/4.;
}
float cov(vec4 a,vec4 b,vec4 color,vec4 extra,vec4 seg,vec2 xy){
 vec2 delta=xy-a.xy;vec2 r=vec2(a.z,a.z*a.w)*.5;
 if(seg.w==1.){vec2 d=a.xy-seg.xy;float f=sat(dot(xy-seg.xy,d)/max(.000001,dot(d,d)));return sat(mix(seg.z,r.x,f)+.5-length(xy-seg.xy-d*f));}
 float cs=extra.x,sn=extra.w;vec2 local=vec2(dot(delta,vec2(cs,sn)),dot(delta,vec2(-sn,cs)));
 float v;
 // A swept command replaces stamp coverage. Reject pixels outside this
 // one segment before computing distance, dual tips or paper texture.
 if(seg.w==2.){
  vec2 pad=vec2(max(seg.z,r.x)+2.);
  if(any(lessThan(xy,min(a.xy,seg.xy)-pad))||any(greaterThan(xy,max(a.xy,seg.xy)+pad)))return 0.;
  vec2 d=a.xy-seg.xy;float f=sat(dot(xy-seg.xy,d)/max(.000001,dot(d,d))),radius=mix(seg.z,r.x,f),dist=length(xy-seg.xy-d*f),h=radius*params[1].x;v=dist<=h?1.:sat((radius+.5-dist)/max(.5,radius-h));
 }else{
  int kind=int(params[2].z);v=((kind==0||(kind==4&&params[1].x==1.&&params[2].w<0.&&params[7].z==0.))&&r.x*r.y<.08)?max(0.,1.-abs(delta.x))*max(0.,1.-abs(delta.y))*min(1.,3.141592653589793*r.x*r.y*(kind==4?.48375:1.)):shape(kind,local,r,extra.y);
 }
 if(params[2].w>=0.)v*=shape(int(params[2].w),local,vec2(r.x,r.x*params[1].z),0.);
 if(b.w>0.&&v>0.){vec2 source=xy;vec2 rot=params[2].xy;float scale=params[1].w;if(params[3].z>0.){if(params[8].y==1.)source-=a.xy;if(params[8].z==1.)rot=vec2(rot.x*cos(extra.z)-rot.y*sin(extra.z),rot.y*cos(extra.z)+rot.x*sin(extra.z));if(params[8].x==1.)scale*=a.z;}vec2 g=vec2(dot(source,rot),dot(source,vec2(-rot.y,rot.x)))/scale;float t;int k=int(params[3].x);if(k==3){if(params[3].z>0.&&params[9].y==1.){ivec2 sz=textureSize(grainImage,0);vec2 z=fract(g)*vec2(sz)-.5;ivec2 i=ivec2(floor(z));vec2 f=fract(z);ivec2 i0=(i%sz+sz)%sz,i1=((i+1)%sz+sz)%sz;t=mix(mix(texelFetch(grainImage,i0,0).r,texelFetch(grainImage,ivec2(i1.x,i0.y),0).r,f.x),mix(texelFetch(grainImage,ivec2(i0.x,i1.y),0).r,texelFetch(grainImage,i1,0).r,f.x),f.y);}else t=img(grainImage,g,true);}else if(k==1)t=.15+.85*pow(abs(sin((g.x+g.y)*3.141592653589793)),.7);else{uint hash=(uint(int(floor(g.x))*73856093)^uint(int(floor(g.y))*19349663))*83492791u;t=float(hash)/4294967295.;if(k==0)t=.25+.75*t;}if(params[3].z>0.){if(params[8].w==1.)t=1.-t;t=params[9].x+(1.-params[9].x)*t;}v*=1.-b.w+b.w*t;}
 return sat(v);
}
vec4 compose(vec4 d,vec4 s,int mode){if(s.a<=0.)return d;
 if(mode==8){
  float a=d.a+s.a*(1.-d.a);
  vec3 c=(d.rgb*d.a+s.rgb*(1.-d.a))/max(a,.000001);
  vec4 q=floor(clamp(vec4(c,a),0.,1.)*255.+.5)/255.;
  return q.a==0.?vec4(0):q;
 }
 if(mode>=4){
  if(d.a<=0.||mode==7)return d;
  vec3 source=s.rgb/s.a;
  if(mode==5)source*=d.rgb;
  if(mode==6)source=1.-(1.-source)*(1.-d.rgb);
  return vec4(floor(clamp(mix(d.rgb,source,s.a),0.,1.)*255.+.5)/255.,d.a);
 }if(mode==3){float a=floor(d.a*(1.-s.a)*255.+.5)/255.;return vec4(d.rgb,a);}vec3 sc=s.rgb/s.a,b=sc;if(mode==1)b=sc*d.rgb;else if(mode==2)b=1.-(1.-sc)*(1.-d.rgb);float a=s.a+d.a*(1.-s.a);vec3 c=((1.-s.a)*d.a*d.rgb+(1.-d.a)*s.a*sc+s.a*d.a*b)/max(a,.000001);vec4 q=floor(clamp(vec4(c,a),0.,1.)*255.+.5)/255.;return q.a==0.?vec4(0):q;}
`;
// A finished coverage texture no longer needs any tip, texture or
// per-command logic. Use exactly the same rounding and blend modes.
export const glCommit=`#version 300 es
precision highp float;precision highp int;
uniform vec4 params[16];uniform sampler2D src,layer;out vec4 result;
${glMath.slice(glMath.indexOf('vec4 compose('))}
void main(){
 ivec2 pos=ivec2(gl_FragCoord.xy);
 vec4 old=texelFetch(src,pos,0);
 result=compose(texelFetch(layer,pos,0),old*params[3].w,int(params[3].y));
}`;
export const glDepositBatch=count=>`#version 300 es
precision highp float;precision highp int;
uniform vec4 params[16],commands[${count*6}];uniform sampler2D src,layer,maskImage,grainImage;out vec4 result;
${glMath}
void main(){ivec2 pos=ivec2(gl_FragCoord.xy);vec4 old=texelFetch(src,pos,0);if(params[0].w==1.){result=compose(texelFetch(layer,pos,0),old*params[3].w,int(params[3].y));return;}vec2 xy=gl_FragCoord.xy+params[0].xy;
 vec4 bounds=params[10];
 if(bounds.z>bounds.x&&(any(lessThan(xy,bounds.xy))||any(greaterThan(xy,bounds.zw)))){result=old;return;}
 for(int j=0;j<${count};j++){if(j>=int(params[0].z))break;int i=j*6;vec4 a=commands[i],b=commands[i+1],color=commands[i+2],extra=commands[i+3],seg=commands[i+4];if(params[3].z==0.&&old.a>=b.y)continue;float k=cov(a,b,color,extra,seg,xy)*b.z;if(params[3].z==2.){old=max(old,vec4(color.rgb,1.)*(k*b.y));continue;}if(params[3].z>0.){k*=b.y;old=old*(1.-k)+vec4(color.rgb,1.)*k;continue;}float d=seg.w==1.?max(0.,b.y*k-old.a):max(0.,b.y-old.a)*k;old+=vec4(color.rgb,1.)*d;}result=old;}`;
export const glDeposit=glDepositBatch(16);
export const glQuad=`#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;
export const glLiveVertex=`#version 300 es
layout(location=0)in vec4 a;layout(location=1)in vec4 b;layout(location=2)in vec4 c;layout(location=3)in vec4 e;layout(location=4)in vec4 s;layout(location=5)in vec4 t;
uniform vec4 params[16];flat out vec4 oa,ob,oc,oe,os;
void main(){oa=a;ob=b;oc=c;oe=e;os=s;vec2 point;if(t.w==-2.){vec2 d=a.xy-s.xy;float len=length(d);vec2 dir=d/max(len,.000001),normal=vec2(-dir.y,dir.x);float radius=a.z*.5+2.;if(gl_VertexID<6){int v=gl_VertexID,ci=(v==1?1:(v==2||v==4)?2:v==5?3:0);point=ci==0?s.xy-dir-normal*radius:ci==1?a.xy+dir-normal*radius:ci==2?a.xy+dir+normal*radius:s.xy-dir+normal*radius;}else{int sector=(gl_VertexID-6)/3,k=(gl_VertexID-6)%3;float angle=atan(dir.y,dir.x),turn=mod(c.w-angle+3.141592653589793,6.283185307179586)-3.141592653589793,margin=t.x,start=angle-sign(turn)*1.5707963267948966+min(0.,turn)-margin,extent=abs(turn)+margin*2.;float phi=start+float(sector+(k==2?1:0))*extent/params[7].y;point=k==0?a.xy:a.xy+vec2(cos(phi),sin(phi))*radius;}}else if(t.w==-1.){int sector=gl_VertexID/12,k=gl_VertexID%12,v=k%6,ci=(v==1?1:(v==2||v==4)?2:v==5?3:0);float angle=-1.5707963267948966+float(sector)*3.141592653589793/params[7].y,next=angle+3.141592653589793/params[7].y;vec2 d=a.xy-s.xy;float len=length(d);vec2 dir=len>.000001?d/len:vec2(1,0),normal=vec2(-dir.y,dir.x),u=dir*cos(angle)+normal*sin(angle),w=dir*cos(next)+normal*sin(next);float outer=a.z*.5+2.,inner=max(0.,a.z*.5-2.);if(k<6){point=ci==0?s.xy+u*inner:ci==1?s.xy+u*outer:ci==2?s.xy+w*outer:s.xy+w*inner;}else{point=ci==0?s.xy+u*outer:ci==1?a.xy+u*outer:ci==2?a.xy+w*outer:s.xy+w*outer;}}else{if(gl_VertexID>=6){gl_Position=vec4(2,2,0,1);return;}vec2 corner=vec2((gl_VertexID==1||gl_VertexID==2||gl_VertexID==4)?1.:0.,(gl_VertexID==2||gl_VertexID==4||gl_VertexID==5)?1.:0.);float radius=max(a.z*.5,s.z)*(s.w>0.?1.:1.414213562)+2.;vec2 start=s.w>0.?s.xy:a.xy;point=mix(min(a.xy,start)-radius,max(a.xy,start)+radius,corner);}vec2 p=(point-params[0].xy)/params[4].xy;gl_Position=vec4(p.x*2.-1.,params[0].w==2.?p.y*2.-1.:1.-p.y*2.,0,1);}`;
export const glLive=`#version 300 es
precision highp float;precision highp int;
uniform vec4 params[16];uniform sampler2D maskImage,grainImage;flat in vec4 oa,ob,oc,oe,os;out vec4 result;
${glMath}
void main(){vec2 xy=vec2(gl_FragCoord.x,params[0].w==2.?gl_FragCoord.y:params[5].y-gl_FragCoord.y)*params[4].xy/params[5].xy+params[0].xy;float k=cov(oa,ob,oc,oe,os,xy)*ob.z;if(params[0].w==1.&&k<1.)discard;float a=params[3].z>0.?ob.y*k:params[6].w==1.?k:ob.y*k;result=vec4(oc.rgb*a,a);}`;
export const glSolidLive=`#version 300 es
precision highp float;
uniform vec4 params[16];flat in vec4 oa,ob,oc,oe,os;out vec4 result;
void main(){vec2 xy=vec2(gl_FragCoord.x,params[0].w==2.?gl_FragCoord.y:params[5].y-gl_FragCoord.y)*params[4].xy/params[5].xy+params[0].xy;vec2 d=oa.xy-os.xy;float f=clamp(dot(xy-os.xy,d)/max(.000001,dot(d,d)),0.,1.);float k=clamp(mix(os.z,oa.z*.5,f)+.5-length(xy-os.xy-d*f),0.,1.);if(params[0].w==1.&&k<1.)discard;float a=ob.y*k;result=vec4(oc.rgb*a,a);}`;
// Same analytic coverage as WebGPU fragmentSweepPlain. Coverage-union
// compilation guarantees a round, saturated, single-color swept material;
// the backend selects this only when every command has zero texture strength.
// Canonical geometry, material opacity and the antialias equation are unchanged.
export const glSweepPlain=`#version 300 es
precision highp float;
uniform vec4 params[16];flat in vec4 oa,ob,oc,os;out vec4 result;
void main(){
 vec2 xy=vec2(gl_FragCoord.x,params[5].y-gl_FragCoord.y)*params[4].xy/params[5].xy+params[0].xy;
 vec2 d=oa.xy-os.xy;float f=clamp(dot(xy-os.xy,d)/max(.000001,dot(d,d)),0.,1.);
 float radius=mix(os.z,oa.z*.5,f),dist=length(xy-os.xy-d*f),h=radius*params[1].x;
 float coverage=dist<=h?1.:clamp((radius+.5-dist)/max(.5,radius-h),0.,1.);
 float a=coverage*ob.z*ob.y;result=vec4(oc.rgb*a,a);
}`;
export const glDisplayVertex=`#version 300 es
uniform vec4 params[16];out vec2 doc;
void main(){vec2 corner=vec2((gl_VertexID==1||gl_VertexID==2||gl_VertexID==4)?1.:0.,(gl_VertexID==2||gl_VertexID==4||gl_VertexID==5)?1.:0.);doc=params[0].xy+corner*128.;vec2 p=doc/params[4].xy;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0,1);}`;
export const glDisplay=`#version 300 es
precision highp float;precision highp int;
uniform vec4 params[16];uniform sampler2D layer,src,maskImage,grainImage;in vec2 doc;out vec4 result;
uniform sampler2D archiveImage;
uniform sampler2D liveImage0;
uniform sampler2D liveImage1;
uniform sampler2D liveImage2;
uniform sampler2D liveImage3;
uniform sampler2D liveImage4;
uniform sampler2D liveImage5;
uniform sampler2D liveImage6;
uniform sampler2D liveImage7;
${glMath}
vec4 preview(int i,ivec2 pos){if(i==0)return texelFetch(liveImage0,pos,0);if(i==1)return texelFetch(liveImage1,pos,0);if(i==2)return texelFetch(liveImage2,pos,0);if(i==3)return texelFetch(liveImage3,pos,0);if(i==4)return texelFetch(liveImage4,pos,0);if(i==5)return texelFetch(liveImage5,pos,0);if(i==6)return texelFetch(liveImage6,pos,0);if(i==7)return texelFetch(liveImage7,pos,0);return vec4(0);}
void main(){ivec2 q=ivec2(doc-params[0].xy),pos=ivec2(gl_FragCoord.xy);vec4 d=texelFetch(layer,q,0),s=texelFetch(src,q,0);float base=params[7].x,through=max(base,params[6].y);if(base>params[6].y){d=texelFetch(archiveImage,pos,0);d.rgb=d.a>0.?d.rgb/d.a:vec3(0);if(params[6].x<=base)s=vec4(0);}bool applied=false;for(int i=0;i<8;i+=2){if(i>=int(params[6].z))break;float id=params[8+i].x;if(id<=through)continue;vec4 a=preview(i,pos),b=preview(i+1,pos);vec4 l=params[8+i].w==3.?max(a,b)*params[8+i].z:params[8+i].w>0.?(params[8+i].w==2.?b+a*(1.-b.a):a+b*(1.-a.a))*params[8+i].z:max(a,b);if(id==params[6].x){if(params[3].z>0.)s=l;else{float delta=max(0.,l.a-s.a);s+=vec4(l.a>0.?l.rgb/l.a:vec3(0),1.)*delta;}d=compose(d,s,int(params[3].y));applied=true;}else{if(!applied&&params[6].x>params[6].y&&params[6].x<id){d=compose(d,s*params[3].w,int(params[3].y));applied=true;}d=compose(d,l,int(params[8+i].y));}}if(!applied)d=compose(d,s*params[3].w,int(params[3].y));result=vec4(d.rgb*d.a,d.a);}`;

// WGSL equations are explicitly matched to the Float64 reference. Integer grain
// hashing uses wrapping u32 arithmetic; geometry is intentionally f32 on GPU.
// The same direct single-preview composition as fragmentSweepDisplay below.
// Use the unchanged straight-alpha composition function from the general shader.
export const glSweepDisplay=`#version 300 es
precision highp float;
uniform vec4 params[16];uniform sampler2D layer,liveImage0,liveImage1;
in vec2 doc;out vec4 result;
${glMath.slice(glMath.indexOf('vec4 compose('))}
void main(){
 ivec2 q=ivec2(doc-params[0].xy),pos=ivec2(gl_FragCoord.xy);
 vec4 base=texelFetch(layer,q,0);
 vec4 paint=max(texelFetch(liveImage0,pos,0),texelFetch(liveImage1,pos,0))*params[8].z;
 vec4 color=compose(base,paint,int(params[8].y));result=vec4(color.rgb*color.a,color.a);
}`;

export const wgMath=`
fn sat(x:f32)->f32{return clamp(x,0.,1.);}
fn img(t:texture_2d<f32>,uv0:vec2f,repeatImage:bool)->f32{var uv=uv0;if(repeatImage){uv=fract(uv);}else if(any(uv<vec2f(0))||any(uv>vec2f(1))){return 0.;}let sz=textureDimensions(t);return textureLoad(t,min(vec2u(floor(uv*vec2f(sz))),sz-1u),0).r;}
fn shape(kind:i32,xy:vec2f,r:vec2f,frame:f32)->f32{
 if(kind==0&&r.x*r.y<.08){return 0.;}
 if(kind==2||kind==3){var a=sat(.5-max(abs(xy.x)-r.x,abs(xy.y)-r.y));if(kind==3){a*=.3+.7*pow(abs(sin(xy.y/max(.35,r.y/max(1.,p.v[1].y))*3.141592653589793)),.5);}return a;}
 if(kind==0&&r.x==r.y){let d=length(xy);let h=r.x*p.v[1].x;if(d<=h){return 1.;}if(p.v[1].x==1.){return sat(r.x+.5-d);}return sat((r.x+.5-d)/max(.5,r.x-h));}
 if(kind==4&&p.v[1].x==1.&&p.v[2].w<0.&&p.v[7].z==0.){let uv=xy/r;let len=length(uv);let u=uv/max(len,1e-12);let xx=u.x*u.x;let yy=u.y*u.y;let c5=u.x*(xx*xx-10.*xx*yy+5.*yy*yy);let s5=u.y*(5.*xx*xx-10.*xx*yy+yy*yy);let a=1.75*s5/max(len,1e-12);let gradient=length(vec2f((u.x-a*u.y)/r.x,(u.y+a*u.x)/r.y));if(len>1e-12){return sat(.5-(len-.65-.35*c5)/max(gradient,1e-12));}return sat(.5+.3*min(r.x,r.y));}
 if(kind==1&&p.v[1].x==1.&&p.v[2].z==1.&&p.v[2].w<0.){let k0=length(xy/r);let k1=length(xy/(r*r));if(k1>1e-12){return sat(.5-k0*(k0-1.)/k1);}return sat(.5+min(r.x,r.y));}
 var sum=0.;for(var x=0;x<2;x++){for(var y=0;y<2;y++){let uv=(xy+vec2f(f32(x)*.5-.25,f32(y)*.5-.25))/r;let d=length(uv);if(kind==6){
  var st=uv/2.+.5;
  if(frame<0.){
    if(any(abs(uv)>vec2f(1.))){continue;}
    if(frame<=-10.){let a=-frame-10.;let n=floor(a/10000.);st.y=(a-10000.*n+min(.999999,st.y))/n;}
    else{if(abs(uv.x)>.06){continue;}st.x=fract(-frame-2.+uv.x*.5);}
  }
  sum+=img(maskImage,st,false);
 }else if(kind==0||kind==1){if(d<1.){if(p.v[1].x==1.){sum+=1.;}else{sum+=sat((1.-d)/max(.001,1.-p.v[1].x));}}}else if(kind==4){if(d<.65+.35*cos(atan2(uv.y,uv.x)*5.)){sum+=1.;}}else if(kind==5){if(abs(uv.y)<sqrt(max(0.,1.-uv.x*uv.x))*(1.-abs(uv.x)*.7)){sum+=1.;}}}}return sum/4.;
}
fn textureCoverage(v0:f32,a:vec4f,b:vec4f,extra:vec4f,xy:vec2f)->f32{var v=v0;
 if(b.w>0.&&v>0.){var source=xy;var rot=p.v[2].xy;var scale=p.v[1].w;if(p.v[3].z>0.){if(p.v[8].y==1.){source-=a.xy;}if(p.v[8].z==1.){rot=vec2f(rot.x*cos(extra.z)-rot.y*sin(extra.z),rot.y*cos(extra.z)+rot.x*sin(extra.z));}if(p.v[8].x==1.){scale*=a.z;}}let g=vec2f(dot(source,rot),dot(source,vec2f(-rot.y,rot.x)))/scale;var t=0.;let k=i32(p.v[3].x);if(k==3){if(p.v[3].z>0.&&p.v[9].y==1.){let sz=vec2i(textureDimensions(grainImage));let z=fract(g)*vec2f(sz)-.5;let i=vec2i(floor(z));let f=fract(z);let i0=(i%sz+sz)%sz;let i1=((i+1)%sz+sz)%sz;t=mix(mix(textureLoad(grainImage,i0,0).r,textureLoad(grainImage,vec2i(i1.x,i0.y),0).r,f.x),mix(textureLoad(grainImage,vec2i(i0.x,i1.y),0).r,textureLoad(grainImage,i1,0).r,f.x),f.y);}else{t=img(grainImage,g,true);}}else if(k==1){t=.15+.85*pow(abs(sin((g.x+g.y)*3.141592653589793)),.7);}else{let hash=((bitcast<u32>(i32(floor(g.x)))*73856093u) ^ (bitcast<u32>(i32(floor(g.y)))*19349663u))*83492791u;t=f32(hash)/4294967295.;if(k==0){t=.25+.75*t;}}if(p.v[3].z>0.){if(p.v[8].w==1.){t=1.-t;}t=p.v[9].x+(1.-p.v[9].x)*t;}v*=1.-b.w+b.w*t;}return sat(v);
}
fn cov(a:vec4f,b:vec4f,color:vec4f,extra:vec4f,seg:vec4f,xy:vec2f)->f32{
 let delta=xy-a.xy;let r=vec2f(a.z,a.z*a.w)*.5;
 if(seg.w==1.){let d=a.xy-seg.xy;let f=sat(dot(xy-seg.xy,d)/max(.000001,dot(d,d)));return sat(mix(seg.z,r.x,f)+.5-length(xy-seg.xy-d*f));}
 let cs=extra.x;let sn=extra.w;let local=vec2f(dot(delta,vec2f(cs,sn)),dot(delta,vec2f(-sn,cs)));var v=0.;
 if(seg.w==2.){
  let pad=vec2f(max(seg.z,r.x)+2.);
  if(any(xy<min(a.xy,seg.xy)-pad)||any(xy>max(a.xy,seg.xy)+pad)){return 0.;}
  let d=a.xy-seg.xy;let f=sat(dot(xy-seg.xy,d)/max(.000001,dot(d,d)));let radius=mix(seg.z,r.x,f);let dist=length(xy-seg.xy-d*f);let h=radius*p.v[1].x;v=select(sat((radius+.5-dist)/max(.5,radius-h)),1.,dist<=h);
 }else{
  let kind=i32(p.v[2].z);if((kind==0||(kind==4&&p.v[1].x==1.&&p.v[2].w<0.&&p.v[7].z==0.))&&r.x*r.y<.08){v=max(0.,1.-abs(delta.x))*max(0.,1.-abs(delta.y))*min(1.,3.141592653589793*r.x*r.y*select(1.,.48375,kind==4));}else{v=shape(kind,local,r,extra.y);}
 }
 if(p.v[2].w>=0.){v*=shape(i32(p.v[2].w),local,vec2f(r.x,r.x*p.v[1].z),0.);}
 return textureCoverage(v,a,b,extra,xy);
}
fn compose(d:vec4f,s:vec4f,mode:i32)->vec4f{if(s.a<=0.){return d;}
 if(mode==8){
  let a=d.a+s.a*(1.-d.a);
  let c=(d.rgb*d.a+s.rgb*(1.-d.a))/max(a,.000001);
  let q=floor(clamp(vec4f(c,a),vec4f(0.),vec4f(1.))*255.+.5)/255.;
  return select(q,vec4f(0.),q.a==0.);
 }
 if(mode>=4){
  if(d.a<=0.||mode==7){return d;}
  var source=s.rgb/s.a;
  if(mode==5){source=source*d.rgb;}
  if(mode==6){source=1.-(1.-source)*(1.-d.rgb);}
  return vec4f(floor(clamp(mix(d.rgb,source,s.a),vec3f(0),vec3f(1))*255.+.5)/255.,d.a);
 }if(mode==3){let a=floor(d.a*(1.-s.a)*255.+.5)/255.;return vec4f(d.rgb,a);}let sc=s.rgb/s.a;var b=sc;if(mode==1){b=sc*d.rgb;}else if(mode==2){b=1.-(1.-sc)*(1.-d.rgb);}let a=s.a+d.a*(1.-s.a);let c=((1.-s.a)*d.a*d.rgb+(1.-d.a)*s.a*sc+s.a*d.a*b)/max(a,.000001);let q=floor(clamp(vec4f(c,a),vec4f(0),vec4f(1))*255.+.5)/255.;if(q.a==0.){return vec4f(0);}return q;}
`;
export const wgDeposit=`
struct Params{v:array<vec4f,16>};struct Commands{v:array<vec4f>};
@group(0)@binding(0)var<uniform>p:Params;
@group(0)@binding(1)var src:texture_2d<f32>;
@group(0)@binding(2)var dst:texture_storage_2d<rgba32float,write>;
@group(0)@binding(3)var<storage,read>commands:Commands;
@group(0)@binding(4)var maskImage:texture_2d<f32>;
@group(0)@binding(5)var grainImage:texture_2d<f32>;
@group(0)@binding(6)var layer:texture_2d<f32>;
@group(0)@binding(7)var layerOut:texture_storage_2d<rgba8unorm,write>;
${wgMath}
@compute @workgroup_size(8,8)fn main(@builtin(global_invocation_id)id:vec3u){if(any(id.xy>=vec2u(128))){return;}let pos=vec2i(id.xy);var old=textureLoad(src,pos,0);if(p.v[0].w==1.){textureStore(layerOut,pos,compose(textureLoad(layer,pos,0),old*p.v[3].w,i32(p.v[3].y)));return;}let xy=vec2f(id.xy)+.5+p.v[0].xy;
 let bounds=p.v[10];
 if(bounds.z>bounds.x&&(any(xy<bounds.xy)||any(xy>bounds.zw))){textureStore(dst,pos,old);return;}
 for(var j=0u;j<u32(p.v[0].z);j++){let i=j*6u;let a=commands.v[i];let b=commands.v[i+1u];let color=commands.v[i+2u];let extra=commands.v[i+3u];let seg=commands.v[i+4u];if(p.v[3].z==0.&&old.a>=b.y){continue;}var k=cov(a,b,color,extra,seg,xy)*b.z;if(p.v[3].z==2.){old=max(old,vec4f(color.rgb,1.)*(k*b.y));continue;}if(p.v[3].z>0.){k*=b.y;old=old*(1.-k)+vec4f(color.rgb,1.)*k;continue;}let delta=select(max(0.,b.y-old.a)*k,max(0.,b.y*k-old.a),seg.w==1.);old+=vec4f(color.rgb,1.)*delta;}textureStore(dst,pos,old);}`;
export const wgLive=`
struct Params{v:array<vec4f,16>};struct Commands{v:array<vec4f>};
@group(0)@binding(0)var<uniform>p:Params;
@group(0)@binding(1)var<storage,read>commands:Commands;
@group(0)@binding(2)var maskImage:texture_2d<f32>;
@group(0)@binding(3)var grainImage:texture_2d<f32>;
${wgMath}
struct VOut{@builtin(position)position:vec4f,@location(0)@interpolate(flat)a:vec4f,@location(1)@interpolate(flat)b:vec4f,@location(2)@interpolate(flat)c:vec4f,@location(3)@interpolate(flat)e:vec4f,@location(4)@interpolate(flat)s:vec4f};
@vertex fn vertex(@builtin(vertex_index)v:u32,@builtin(instance_index)n:u32)->VOut{let a=commands.v[n*6u];let s=commands.v[n*6u+4u];let tail=commands.v[n*6u+5u];var o:VOut;o.a=a;o.b=commands.v[n*6u+1u];o.c=commands.v[n*6u+2u];o.e=commands.v[n*6u+3u];o.s=s;var point:vec2f;if(tail.w==-2.){let d=a.xy-s.xy;let len=length(d);let dir=d/max(len,.000001);let normal=vec2f(-dir.y,dir.x);let radius=a.z*.5+2.;if(v<6u){var ci=0u;if(v==1u){ci=1u;}else if(v==2u||v==4u){ci=2u;}else if(v==5u){ci=3u;}let points=array<vec2f,4>(s.xy-dir-normal*radius,a.xy+dir-normal*radius,a.xy+dir+normal*radius,s.xy-dir+normal*radius);point=points[ci];}else{let sector=(v-6u)/3u;let k=(v-6u)%3u;let angle=atan2(dir.y,dir.x);let turn=(o.c.w-angle+3.141592653589793)-floor((o.c.w-angle+3.141592653589793)/6.283185307179586)*6.283185307179586-3.141592653589793;let margin=tail.x;let start=angle-sign(turn)*1.5707963267948966+min(0.,turn)-margin;let extent=abs(turn)+margin*2.;let phi=start+f32(sector+select(0u,1u,k==2u))*extent/p.v[7].y;point=select(a.xy+vec2f(cos(phi),sin(phi))*radius,a.xy,k==0u);}}else if(tail.w==-1.){let sector=v/12u;let k=v%12u;let vi=k%6u;var ci=0u;if(vi==1u){ci=1u;}else if(vi==2u||vi==4u){ci=2u;}else if(vi==5u){ci=3u;}let angle=-1.5707963267948966+f32(sector)*3.141592653589793/p.v[7].y;let next=angle+3.141592653589793/p.v[7].y;let delta=a.xy-s.xy;let len=length(delta);let dir=select(vec2f(1,0),delta/max(len,.000001),len>.000001);let normal=vec2f(-dir.y,dir.x);let u=dir*cos(angle)+normal*sin(angle);let w=dir*cos(next)+normal*sin(next);let outer=a.z*.5+2.;let inner=max(0.,a.z*.5-2.);var points:array<vec2f,4>;if(k<6u){points=array<vec2f,4>(s.xy+u*inner,s.xy+u*outer,s.xy+w*outer,s.xy+w*inner);}else{points=array<vec2f,4>(s.xy+u*outer,a.xy+u*outer,a.xy+w*outer,s.xy+w*outer);}point=points[ci];}else{if(v>=6u){o.position=vec4f(2,2,0,1);return o;}let corner=vec2f(select(0.,1.,v==1u||v==2u||v==4u),select(0.,1.,v==2u||v==4u||v==5u));let radius=max(a.z*.5,s.z)*select(1.414213562,1.,s.w>0.)+2.;let start=select(a.xy,s.xy,s.w>0.);point=mix(min(a.xy,start)-radius,max(a.xy,start)+radius,corner);}let xy=(point-p.v[0].xy)/p.v[4].xy;o.position=vec4f(xy.x*2.-1.,1.-xy.y*2.,0,1);return o;}
@fragment fn fragment(v:VOut)->@location(0)vec4f{let xy=v.position.xy*p.v[4].xy/p.v[5].xy+p.v[0].xy;let k=cov(v.a,v.b,v.c,v.e,v.s,xy)*v.b.z;let a=select(v.b.y*k,k,p.v[6].w==1.&&p.v[3].z==0.);return vec4f(v.c.rgb*a,a);}
// Coverage-union materials bypass unrelated tip-shape and dual-tip branches.
fn sweepCoverage(v:VOut,xy:vec2f)->f32{let d=v.a.xy-v.s.xy;let f=sat(dot(xy-v.s.xy,d)/max(.000001,dot(d,d)));let radius=mix(v.s.z,v.a.z*.5,f);let dist=length(xy-v.s.xy-d*f);let h=radius*p.v[1].x;return select(sat((radius+.5-dist)/max(.5,radius-h)),1.,dist<=h);}
@fragment fn fragmentSweep(v:VOut)->@location(0)vec4f{let xy=v.position.xy*p.v[4].xy/p.v[5].xy+p.v[0].xy;let a=textureCoverage(sweepCoverage(v,xy),v.a,v.b,v.e,xy)*v.b.z*v.b.y;return vec4f(v.c.rgb*a,a);}
@fragment fn fragmentSweepPlain(v:VOut)->@location(0)vec4f{let xy=v.position.xy*p.v[4].xy/p.v[5].xy+p.v[0].xy;let a=sweepCoverage(v,xy)*v.b.z*v.b.y;return vec4f(v.c.rgb*a,a);}
@fragment fn fragmentOpaque(v:VOut)->@location(0)vec4f{let xy=v.position.xy*p.v[4].xy/p.v[5].xy+p.v[0].xy;let k=cov(v.a,v.b,v.c,v.e,v.s,xy)*v.b.z;if(k<1.){discard;}return vec4f(v.c.rgb*v.b.y,v.b.y);}
fn solidCoverage(v:VOut)->f32{let xy=v.position.xy*p.v[4].xy/p.v[5].xy+p.v[0].xy;let d=v.a.xy-v.s.xy;let f=clamp(dot(xy-v.s.xy,d)/max(.000001,dot(d,d)),0.,1.);return clamp(mix(v.s.z,v.a.z*.5,f)+.5-length(xy-v.s.xy-d*f),0.,1.);}
@fragment fn fragmentSolid(v:VOut)->@location(0)vec4f{let a=v.b.y*solidCoverage(v);return vec4f(v.c.rgb*a,a);}
@fragment fn fragmentOpaqueSolid(v:VOut)->@location(0)vec4f{if(solidCoverage(v)<1.){discard;}return vec4f(v.c.rgb*v.b.y,v.b.y);}
`;
export const wgDisplay=`
struct Params{v:array<vec4f,16>};
@group(0)@binding(0)var<uniform>p:Params;
@group(0)@binding(1)var layer:texture_2d<f32>;
@group(0)@binding(2)var src:texture_2d<f32>;
@group(0)@binding(3)var liveImage0:texture_2d<f32>;
@group(0)@binding(4)var liveImage1:texture_2d<f32>;
@group(0)@binding(5)var liveImage2:texture_2d<f32>;
@group(0)@binding(6)var liveImage3:texture_2d<f32>;
@group(0)@binding(7)var liveImage4:texture_2d<f32>;
@group(0)@binding(8)var liveImage5:texture_2d<f32>;
@group(0)@binding(9)var liveImage6:texture_2d<f32>;
@group(0)@binding(10)var liveImage7:texture_2d<f32>;
@group(0)@binding(11)var archiveImage:texture_2d<f32>;

// The shared math references mask/grain even when display only uses composition.
fn compose(d:vec4f,s:vec4f,mode:i32)->vec4f{if(s.a<=0.){return d;}
 if(mode==8){
  let a=d.a+s.a*(1.-d.a);
  let c=(d.rgb*d.a+s.rgb*(1.-d.a))/max(a,.000001);
  let q=floor(clamp(vec4f(c,a),vec4f(0.),vec4f(1.))*255.+.5)/255.;
  return select(q,vec4f(0.),q.a==0.);
 }
 if(mode>=4){
  if(d.a<=0.||mode==7){return d;}
  var source=s.rgb/s.a;
  if(mode==5){source=source*d.rgb;}
  if(mode==6){source=1.-(1.-source)*(1.-d.rgb);}
  return vec4f(floor(clamp(mix(d.rgb,source,s.a),vec3f(0),vec3f(1))*255.+.5)/255.,d.a);
 }if(mode==3){let a=floor(d.a*(1.-s.a)*255.+.5)/255.;return vec4f(d.rgb,a);}let sc=s.rgb/s.a;var b=sc;if(mode==1){b=sc*d.rgb;}else if(mode==2){b=1.-(1.-sc)*(1.-d.rgb);}let a=s.a+d.a*(1.-s.a);let c=((1.-s.a)*d.a*d.rgb+(1.-d.a)*s.a*sc+s.a*d.a*b)/max(a,.000001);let q=floor(clamp(vec4f(c,a),vec4f(0),vec4f(1))*255.+.5)/255.;if(q.a==0.){return vec4f(0);}return q;}
fn preview(i:i32,pos:vec2i)->vec4f{if(i==0){return textureLoad(liveImage0,pos,0);}if(i==1){return textureLoad(liveImage1,pos,0);}if(i==2){return textureLoad(liveImage2,pos,0);}if(i==3){return textureLoad(liveImage3,pos,0);}if(i==4){return textureLoad(liveImage4,pos,0);}if(i==5){return textureLoad(liveImage5,pos,0);}if(i==6){return textureLoad(liveImage6,pos,0);}if(i==7){return textureLoad(liveImage7,pos,0);}return vec4f(0);}
struct VOut{@builtin(position)position:vec4f,@location(0)doc:vec2f};
@vertex fn vertex(@builtin(vertex_index)v:u32)->VOut{let corner=vec2f(select(0.,1.,v==1u||v==2u||v==4u),select(0.,1.,v==2u||v==4u||v==5u));var o:VOut;o.doc=p.v[0].xy+corner*128.;let xy=o.doc/p.v[4].xy;o.position=vec4f(xy.x*2.-1.,1.-xy.y*2.,0,1);return o;}
@fragment fn fragment(v:VOut)->@location(0)vec4f{let q=vec2i(v.doc-p.v[0].xy);var d=textureLoad(layer,q,0);var s=textureLoad(src,q,0);let base=p.v[7].x;let through=max(base,p.v[6].y);if(base>p.v[6].y){d=textureLoad(archiveImage,vec2i(v.position.xy),0);d=vec4f(d.rgb/max(d.a,.000001),d.a);if(p.v[6].x<=base){s=vec4f(0);}}var applied=false;for(var i=0;i<8;i+=2){if(i>=i32(p.v[6].z)){break;}let id=p.v[8+i].x;if(id<=through){continue;}let a=preview(i,vec2i(v.position.xy));let b=preview(i+1,vec2i(v.position.xy));let l=select(select(max(a,b),select(a+b*(1.-a.a),b+a*(1.-b.a),p.v[8+i].w==2.)*p.v[8+i].z,p.v[8+i].w>0.),max(a,b)*p.v[8+i].z,p.v[8+i].w==3.);if(id==p.v[6].x){if(p.v[3].z>0.){s=l;}else{let delta=max(0.,l.a-s.a);s+=vec4f(l.rgb/max(l.a,.000001),1.)*delta;}d=compose(d,s,i32(p.v[3].y));applied=true;}else{if(!applied&&p.v[6].x>p.v[6].y&&p.v[6].x<id){d=compose(d,s*p.v[3].w,i32(p.v[3].y));applied=true;}d=compose(d,l,i32(p.v[8+i].y));}}if(!applied){d=compose(d,s*p.v[3].w,i32(p.v[3].y));}return vec4f(d.rgb*d.a,d.a);}
// Single MAX-coverage overlay over a committed tile has no archive or formal source.
@fragment fn fragmentSweepDisplay(v:VOut)->@location(0)vec4f{let q=vec2i(v.doc-p.v[0].xy);let pos=vec2i(v.position.xy);let base=textureLoad(layer,q,0);let paint=max(textureLoad(liveImage0,pos,0),textureLoad(liveImage1,pos,0))*p.v[8].z;let composited=compose(base,paint,i32(p.v[8].y));return vec4f(composited.rgb*composited.a,composited.a);}
`;

// Handoff feedback is composed in bounded groups in a 128px scratch tile.
// Keep straight alpha between groups; compose() already rounds every stroke to
// the same RGBA8 values used by strict deposition. Premultiply only for display.
const glShapeCoverage=`uniform highp sampler2D layerMaskImage;
float shapeCoverage(ivec2 q){
 float kind=params[5].z;
 if(kind==0.)return 1.;
 if(kind==1.)return params[5].w;
 return texelFetch(layerMaskImage,q,0).r;
}`;
const wgShapeCoverage=`@group(0)@binding(12)var layerMaskImage:texture_2d<f32>;
fn shapeCoverage(q:vec2i)->f32{
 let kind=p.v[5].z;
 if(kind==0.){return 1.;}
 if(kind==1.){return p.v[5].w;}
 return textureLoad(layerMaskImage,q,0).r;
}`;
export const glFeedbackComposeVertex=glDisplayVertex.replace('vec2 p=doc/params[4].xy;', 'vec2 p=corner;');
export const glFeedbackCompose=glDisplay.replace('pos=ivec2(gl_FragCoord.xy)', 'pos=ivec2(q.x,127-q.y)').replace('void main()',glShapeCoverage+'\nvoid main()').replace('result=vec4(d.rgb*d.a,d.a);', 'result=vec4(d.rgb,d.a*shapeCoverage(q));');
// Same quantized composition, directly into the retained scene. Sparse previews
// use tile-local feedback coordinates; no intermediate RGBA8 copy is needed.
const glClipCoverage=`float clipCoverage(ivec2 q){
 float kind=params[7].y;
 if(kind<.5)return 1.;
 if(kind<1.5)return params[7].z;
 if(kind>2.5)q.y=127-q.y;
 return texelFetch(archiveImage,q,0).a*params[7].z;
}`;
const wgClipCoverage=`fn clipCoverage(q:vec2i)->f32{
 let kind=p.v[7].y;
 if(kind<.5){return 1.;}
 if(kind<1.5){return p.v[7].z;}
 return textureLoad(archiveImage,q,0).a*p.v[7].z;
}`;
// Committed layer only: identical premultiplication to glFeedbackDirect.
// The layer's row zero is document top (unlike the intermediate feedback tile).
export const glCommittedLayer=`#version 300 es
precision highp float;precision highp int;
uniform vec4 params[16];uniform sampler2D layer;in vec2 doc;out vec4 result;
void main(){
 vec4 d=texelFetch(layer,ivec2(doc-params[0].xy),0);
 result=vec4(d.rgb*d.a,d.a)*params[7].w;
}`;
export const glFeedbackDirect=glDisplay.replace('pos=ivec2(gl_FragCoord.xy)', 'pos=ivec2(q.x,127-q.y)').replace('void main()',glShapeCoverage+glClipCoverage+'\nvoid main()');
export const glFeedbackContinue=glFeedbackCompose.replace('d=texelFetch(layer,q,0)', 'd=texelFetch(layer,ivec2(q.x,127-q.y),0)');
export const glFeedbackTile=`#version 300 es
precision highp float;precision highp int;uniform vec4 params[16];uniform sampler2D layer,archiveImage;in vec2 doc;out vec4 result;
${glShapeCoverage}
${glClipCoverage}
void main(){ivec2 q=ivec2(doc-params[0].xy);vec4 color=texelFetch(layer,ivec2(q.x,127-q.y),0);result=vec4(color.rgb*color.a,color.a);}`;
export const wgFeedbackCompose=wgDisplay.replace('let xy=o.doc/p.v[4].xy;', 'let xy=corner;').replace('@fragment fn fragment(',wgShapeCoverage+'\n@fragment fn fragment(').replace('return vec4f(d.rgb*d.a,d.a);', 'return vec4f(d.rgb,d.a*shapeCoverage(q));');
export const wgFeedbackTile=wgDisplay.slice(0,wgDisplay.indexOf('@fragment fn fragment('))+`
${wgShapeCoverage}
${wgClipCoverage}
@fragment fn fragment(v:VOut)->@location(0)vec4f{let q=vec2i(v.doc-p.v[0].xy);let color=textureLoad(layer,q,0);return vec4f(color.rgb*color.a,color.a);}`;

export const wgFeedbackDirect=wgDisplay.replace('@fragment fn fragment(',wgShapeCoverage+wgClipCoverage+'\n@fragment fn fragment(').replaceAll('preview(i,vec2i(v.position.xy))','preview(i,q)').replaceAll('preview(i+1,vec2i(v.position.xy))','preview(i+1,q)');
