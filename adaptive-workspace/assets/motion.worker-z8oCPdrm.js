(function(){Object.freeze({maxSize:4096,maxCoordinate:1e8,maxCommands:2e6,maxGeometry:5e5,pageCommands:256,maxTailCommands:8192,maxWorkingBytes:134217728,maxJsonBytes:134217728});let e=[[0,0],[1,1]];Object.freeze([Object.freeze([0,0]),Object.freeze([1,1])]);let t=(e,t=0,n=1)=>Math.max(t,Math.min(n,e)),n=e=>structuredClone(e),r=e=>{if(typeof e!=`string`||!e.length||e.length>4096)throw Error(`invalid text`)},i={kind:`paper`,resource:null,strength:0,minimum:0,scale:2,sizeMode:`absolute`,space:`paper`,rotation:0,followDirection:!1,invert:!1,aa:!1},a={mode:`none`,unit:`distance`,length:0,minimum:1,curve:e},o={scope:`brush`,enabled:!1,start:0,end:0,minimum:.03,curve:e};function s(t,r,s={}){return c({format:`illustro-brush-preset`,version:2,engine:`illustro-foundation-1`,id:t,name:r,category:`基準ブラシ`,purpose:r,kind:`mono`,renderer:`auto`,size:16,opacity:1,flow:1,color:[.12,.15,.2],blend:`normal`,paint:`saturated`,tip:{shape:`round`,resource:null,aspect:1,hardness:1,angle:0,direction:!1,azimuth:!1,twist:!1},spacing:{unit:`relative`,value:.09,minimum:.25,maximum:32,exposureMs:0},pressure:{deviceCurve:e,curve:e,smoothing:.15,fallback:1,sizeSlope:0},stabilization:{scope:`brush`,constant:.25,fast:0,speedMode:`increase`,post:0},forceFade:n(o),prediction:{enabled:!1,source:`auto`,horizon:6,maxDistance:.75,turnCos:.95},dynamics:[],uiSizeRange:null,limits:{size:[.01,4096],opacity:[0,1],flow:[0,1]},taper:{size:{start:n(a),end:n(a)},opacity:{start:n(a),end:n(a)},flow:{start:n(a),end:n(a)},grain:{start:n(a),end:n(a)}},texture:{tip:n(i),paper:n(i),stroke:n(i)},scatter:{enabled:!1,radius:0,radiusMode:`relative`,particleSize:1,sizeMode:`relative`,density:1,bias:0,rotation:`tip`},random:[],resources:{},extensions:{}},s)}function c(e,t){let r=n(e);for(let[i,a]of Object.entries(t))r[i]=a&&typeof a==`object`&&!Array.isArray(a)&&e[i]&&typeof e[i]==`object`&&!Array.isArray(e[i])?c(e[i],a):n(a);return r}new class{constructor(){this.providers=/* @__PURE__ */ new Map}register(e,t){if(r(e),this.providers.has(e)||typeof t.compile!=`function`)throw Error(`invalid renderer provider`);return this.providers.set(e,t),()=>this.providers.delete(e)}compile(e,t){let r=this.providers.get(e.renderer);if(!r)throw Error(`renderer extension required: `+e.renderer);return r.compile(n(e),n(t))}};let l=(t,n=e)=>({source:`pressure`,target:`size`,mode:`multiply`,min:t,max:1,curve:n});function u(){let e=(e,t)=>{let n=Math.imul((e&31)+32*(t&31)+1,73244475);return n=Math.imul(n^n>>>16,73244475),((n^n>>>16)>>>0)/4294967295};return{kind:`texture`,width:32,height:32,alpha:Array.from({length:1024},(n,r)=>{let i=r%32,a=r>>5,o=(e(i-1,a)+e(i+1,a)+e(i+2,a+1))/3,s=(e(i,a-1)+e(i-1,a-1)+e(i,a+1))/3;return Math.round(255*t(.49+1.32*(.62*e(i,a)+.24*o+.14*s-.5)))/255}),label:`黒鉛用紙`}}s(`foundation-g-pen`,`Gペン`,{size:16,uiSizeRange:[.75,30],limits:{size:[.75,4096]},dynamics:[l(.03,[[0,0],[.25,.12],[.6,.55],[1,1]])],pressure:{smoothing:.2,sizeSlope:1.75},forceFade:{enabled:!0,start:.12,end:.4,minimum:.03,curve:[[0,0],[.35,.1],[.7,.55],[1,1]]},taper:{size:{start:{mode:`ramp`,unit:`distance`,length:12,minimum:.08,curve:[[0,0],[.3,.1],[.7,.55],[1,1]]},end:{mode:`none`,unit:`distance`,length:0,minimum:1,curve:e}}},purpose:`強制入り抜きONでは、ブラシサイズと軌跡から独立した最終線を生成する。OFFでは通常の筆圧・入り抜きを使う。`}),s(`foundation-round-pen`,`丸ペン`,{size:4,uiSizeRange:[.3,60],dynamics:[l(.12)],pressure:{smoothing:.25},purpose:`細い曲線・小さい形・短線を筆圧で描く。`}),s(`foundation-technical`,`ミリペン / 製図ペン`,{size:4,uiSizeRange:[.3,60],purpose:`太さと濃さが一定の線を描く。`}),s(`foundation-marker`,`マーカー`,{size:128,uiSizeRange:[1,500],opacity:.45,purpose:`一筆の濃さを一定に保ち、別の線とは重なります。`}),s(`foundation-pencil`,`鉛筆`,{size:4,uiSizeRange:[.3,120],flow:1,renderer:`sweep`,tip:{hardness:.9},resources:{graphite:u()},texture:{paper:{kind:`image`,resource:`graphite`,strength:.96,scale:36,aa:!0}},dynamics:[l(.2),{source:`pressure`,target:`flow`,mode:`multiply`,min:.35,max:1,curve:[[0,0],[.3,.12],[1,1]]},{source:`pressure`,target:`grain`,mode:`multiply`,min:.55,max:1.1,curve:[[0,1],[1,0]]}],spacing:{value:.12},purpose:`筆圧で太さと黒鉛の付着量・粒状感が変わる。薄い筆圧を透明度だけで表現しない。`}),s(`foundation-hard-eraser`,`硬い消しゴム`,{size:128,uiSizeRange:[1,1e3],blend:`erase`,purpose:`丸い輪郭で消す。線画と同じ連続描画を使います。`}),s(`foundation-soft-eraser`,`柔らかい消しゴム`,{size:128,uiSizeRange:[1,1e3],blend:`erase`,renderer:`sweep`,tip:{hardness:.05},flow:.65,spacing:{value:.12},purpose:`柔らかい輪郭で少しずつ消す。`}),[`normal`,`darken`,`lighten`,`multiply`,`screen`,`color-burn`,`color-dodge`,`hard-light`,`overlay`,`soft-light`,`difference`,`exclusion`,`linear-burn`,`linear-dodge`,`vivid-light`,`linear-light`,`pin-light`,`hard-mix`,`subtract`,`divide`,`hue`,`saturation`,`color`,`luminosity`,`dissolve`].indexOf(`linear-dodge`);let d=/* @__PURE__ */ new WeakMap,f=/* @__PURE__ */ new WeakMap;function p(e,t){let n=e[t];if(n===void 0)return null;let r=d.get(e);if(r||(r=/* @__PURE__ */ new Map,d.set(e,r)),r.has(t))return r.get(t);let i;if(n.length===2)i=(/* @__PURE__ */ new Uint8Array(4096)).fill(parseInt(n,16));else{let e=atob(n);i=new Uint8Array(e.length);for(let t=0;t<e.length;t++)i[t]=e.charCodeAt(t)}return r.size>=64&&r.delete(r.keys().next().value),r.set(t,i),i}function m(e,t,n){let r=/* @__PURE__ */ new Uint8Array(16384),i=Array.from({length:128},(n,r)=>{let i=Math.floor((t+r+.5-e.x)/e.scaleX),a=Math.floor(i/64);return[a,i-a*64]});for(let t=0;t<128;t++){let a=Math.floor((n+t+.5-e.y)/e.scaleY),o=Math.floor(a/64),s=(a-o*64)*64,c,l;for(let n=0;n<128;n++){let[a,u]=i[n];c!==a&&(c=a,l=p(e.tiles,a+`,`+o)),r[t*128+n]=l?.[s+u]??255}}return r}function h(e,t){if(e.beginPath(),t.shape===`path`){let[n,...r]=t.points;e.moveTo(n.x,n.y);for(let{x:t,y:n}of r)e.lineTo(t,n);e.closePath()}else t.shape===`ellipse`?e.ellipse(t.x+t.width/2,t.y+t.height/2,t.width/2,t.height/2,0,0,2*Math.PI):e.rect(t.x,t.y,t.width,t.height)}let g=/* @__PURE__ */ new WeakMap;function _(e,t,n){let r=g.get(e);if(!r){if(e.shape===`path`){let t=e.points.map(e=>e.x),n=e.points.map(e=>e.y);r=[Math.min(...t),Math.min(...n),Math.max(...t),Math.max(...n)]}else r=[e.x,e.y,e.x+e.width,e.y+e.height];g.set(e,r)}if(t>=r[2]||n>=r[3]||t+128<=r[0]||n+128<=r[1])return 0;if(e.shape===`rectangle`&&t>=r[0]&&n>=r[1]&&t+128<=r[2]&&n+128<=r[3])return 255;let i=(typeof OffscreenCanvas==`function`?new OffscreenCanvas(128,128):Object.assign(document.createElement(`canvas`),{width:128,height:128})).getContext(`2d`,{willReadFrequently:!0});if(!i)throw Error(`Unable to rasterize layer mask`);i.translate(-t,-n),h(i,e),i.fill(`evenodd`);let a=i.getImageData(0,0,128,128).data,o=/* @__PURE__ */ new Uint8Array(16384);for(let e=0;e<o.length;e++)o[e]=a[e*4+3];return o}let v=(e,t)=>Math.round(255-(e.inverted?t:255-t)*e.density);function y(e,t){if(!e?.enabled||!e.density)return 255;let n=f.get(e);if(n||(n=/* @__PURE__ */ new Map,f.set(e,n)),n.has(t))return n.get(t);let[r,i]=t.split(`,`).map(e=>Number(e)*128),a=e.shape===`pixels`?m(e,r,i):_(e,r,i),o;if(typeof a==`number`)o=v(e,a);else{if(e.inverted||e.density!==1)for(let t=0;t<a.length;t++)a[t]=v(e,a[t]);o=a.every(e=>e===a[0])?a[0]:a}return n.size>=32&&n.delete(n.keys().next().value),n.set(t,o),o}let b=`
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
`;`${b.slice(b.indexOf(`vec4 compose(`))}`,(e=>`#version 300 es
precision highp float;precision highp int;
uniform vec4 params[16],commands[${e*6}];uniform sampler2D src,layer,maskImage,grainImage;out vec4 result;
${b}
void main(){ivec2 pos=ivec2(gl_FragCoord.xy);vec4 old=texelFetch(src,pos,0);if(params[0].w==1.){result=compose(texelFetch(layer,pos,0),old*params[3].w,int(params[3].y));return;}vec2 xy=gl_FragCoord.xy+params[0].xy;
 vec4 bounds=params[10];
 if(bounds.z>bounds.x&&(any(lessThan(xy,bounds.xy))||any(greaterThan(xy,bounds.zw)))){result=old;return;}
 for(int j=0;j<${e};j++){if(j>=int(params[0].z))break;int i=j*6;vec4 a=commands[i],b=commands[i+1],color=commands[i+2],extra=commands[i+3],seg=commands[i+4];if(params[3].z==0.&&old.a>=b.y)continue;float k=cov(a,b,color,extra,seg,xy)*b.z;if(params[3].z==2.){old=max(old,vec4(color.rgb,1.)*(k*b.y));continue;}if(params[3].z>0.){k*=b.y;old=old*(1.-k)+vec4(color.rgb,1.)*k;continue;}float d=seg.w==1.?max(0.,b.y*k-old.a):max(0.,b.y-old.a)*k;old+=vec4(color.rgb,1.)*d;}result=old;}`)(16);let x=`#version 300 es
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
${b}
vec4 preview(int i,ivec2 pos){if(i==0)return texelFetch(liveImage0,pos,0);if(i==1)return texelFetch(liveImage1,pos,0);if(i==2)return texelFetch(liveImage2,pos,0);if(i==3)return texelFetch(liveImage3,pos,0);if(i==4)return texelFetch(liveImage4,pos,0);if(i==5)return texelFetch(liveImage5,pos,0);if(i==6)return texelFetch(liveImage6,pos,0);if(i==7)return texelFetch(liveImage7,pos,0);return vec4(0);}
void main(){ivec2 q=ivec2(doc-params[0].xy),pos=ivec2(gl_FragCoord.xy);vec4 d=texelFetch(layer,q,0),s=texelFetch(src,q,0);float base=params[7].x,through=max(base,params[6].y);if(base>params[6].y){d=texelFetch(archiveImage,pos,0);d.rgb=d.a>0.?d.rgb/d.a:vec3(0);if(params[6].x<=base)s=vec4(0);}bool applied=false;for(int i=0;i<8;i+=2){if(i>=int(params[6].z))break;float id=params[8+i].x;if(id<=through)continue;vec4 a=preview(i,pos),b=preview(i+1,pos);vec4 l=params[8+i].w==3.?max(a,b)*params[8+i].z:params[8+i].w>0.?(params[8+i].w==2.?b+a*(1.-b.a):a+b*(1.-a.a))*params[8+i].z:max(a,b);if(id==params[6].x){if(params[3].z>0.)s=l;else{float delta=max(0.,l.a-s.a);s+=vec4(l.a>0.?l.rgb/l.a:vec3(0),1.)*delta;}d=compose(d,s,int(params[3].y));applied=true;}else{if(!applied&&params[6].x>params[6].y&&params[6].x<id){d=compose(d,s*params[3].w,int(params[3].y));applied=true;}d=compose(d,l,int(params[8+i].y));}}if(!applied)d=compose(d,s*params[3].w,int(params[3].y));result=vec4(d.rgb*d.a,d.a);}`;`${b.slice(b.indexOf(`vec4 compose(`))}`;let S=`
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
`,C=`uniform highp sampler2D layerMaskImage;
float shapeCoverage(ivec2 q){
 float kind=params[5].z;
 if(kind==0.)return 1.;
 if(kind==1.)return params[5].w;
 return texelFetch(layerMaskImage,q,0).r;
}`,w=`@group(0)@binding(12)var layerMaskImage:texture_2d<f32>;
fn shapeCoverage(q:vec2i)->f32{
 let kind=p.v[5].z;
 if(kind==0.){return 1.;}
 if(kind==1.){return p.v[5].w;}
 return textureLoad(layerMaskImage,q,0).r;
}`,T=x.replace(`pos=ivec2(gl_FragCoord.xy)`,`pos=ivec2(q.x,127-q.y)`).replace(`void main()`,C+`
void main()`).replace(`result=vec4(d.rgb*d.a,d.a);`,`result=vec4(d.rgb,d.a*shapeCoverage(q));`);x.replace(`pos=ivec2(gl_FragCoord.xy)`,`pos=ivec2(q.x,127-q.y)`).replace(`void main()`,C+`float clipCoverage(ivec2 q){
 float kind=params[7].y;
 if(kind<.5)return 1.;
 if(kind<1.5)return params[7].z;
 if(kind>2.5)q.y=127-q.y;
 return texelFetch(archiveImage,q,0).a*params[7].z;
}`+`
void main()`),T.replace(`d=texelFetch(layer,q,0)`,`d=texelFetch(layer,ivec2(q.x,127-q.y),0)`),S.replace(`let xy=o.doc/p.v[4].xy;`,`let xy=corner;`).replace(`@fragment fn fragment(`,w+`
@fragment fn fragment(`).replace(`return vec4f(d.rgb*d.a,d.a);`,`return vec4f(d.rgb,d.a*shapeCoverage(q));`),S.slice(0,S.indexOf(`@fragment fn fragment(`))+``,S.replace(`@fragment fn fragment(`,w+`fn clipCoverage(q:vec2i)->f32{
 let kind=p.v[7].y;
 if(kind<.5){return 1.;}
 if(kind<1.5){return p.v[7].z;}
 return textureLoad(archiveImage,q,0).a*p.v[7].z;
}`+`
@fragment fn fragment(`).replaceAll(`preview(i,vec2i(v.position.xy))`,`preview(i,q)`).replaceAll(`preview(i+1,vec2i(v.position.xy))`,`preview(i+1,q)`),new Uint8Array(Uint32Array.of(1).buffer)[0];let E=e=>`#version 300 es
precision highp float;
uniform sampler2D source;uniform vec4 viewScreen,viewDocument,viewMotion,viewOptions;
in vec2 documentPosition;out vec4 outColor;
vec4 takePixel(ivec2 p){
 ivec2 size=textureSize(source,0);
 if(viewOptions.x>0.5||viewOptions.z>0.5)p=ivec2((p.x%size.x+size.x)%size.x,(p.y%size.y+size.y)%size.y);
 else p=clamp(p,ivec2(0),size-1);
 return texelFetch(source,p,0);
}
void main(){
 vec2 doc=documentPosition;
 vec2 margin=max(0.,viewOptions.x-1.)*viewDocument.xy;
 if(viewOptions.x!=1.&&(any(lessThan(doc,-margin))||any(greaterThanEqual(doc,viewDocument.xy+margin)))){
  // The space around the paper never changes color as the document moves.
  outColor=vec4(.839216,.839216,.839216,1.);return;
 }
 ${e}
 vec2 clamped=clamp(doc,vec2(0.),viewDocument.xy);
 float edge=all(equal(doc,clamped))?min(min(doc.x,doc.y),min(viewDocument.x-doc.x,viewDocument.y-doc.y)):distance(doc,clamped);
 float distanceToEdge=edge*viewDocument.z;
 float outline=(1.-smoothstep(0.,1.25,distanceToEdge))*.6;
 outColor=vec4(mix(paperColor,vec3(.60,.68,.81),outline),1.);
}`;E(`vec3 paperColor=vec3(1.);`),E(` float scale=max(1.,viewOptions.w);vec2 pixel=vec2(doc.x,viewOptions.z>.5?doc.y:viewDocument.y-doc.y)/scale-.5;
 ivec2 at=ivec2(floor(pixel));vec2 w=fract(pixel);
 vec4 color;float footprint=max(viewScreen.z/viewScreen.x,viewScreen.w/viewScreen.y)/viewDocument.z/scale;
 if(viewOptions.y<.5&&footprint>1.5){
 int taps=int(clamp(ceil(footprint),2.,8.));vec4 accum=vec4(0.);
 for(int yy=0;yy<8;yy++){if(yy>=taps)break;for(int xx=0;xx<8;xx++){if(xx>=taps)break;
 vec2 location=pixel+(vec2(float(xx)+.5,float(yy)+.5)/float(taps)-.5)*footprint;accum+=takePixel(ivec2(floor(location+.5)));}}
 color=accum/float(taps*taps);
 }else color=viewOptions.y>.5?takePixel(ivec2(floor(pixel+.5))):mix(mix(takePixel(at),takePixel(at+ivec2(1,0)),w.x),mix(takePixel(at+ivec2(0,1)),takePixel(at+ivec2(1,1)),w.x),w.y);
 vec3 paperColor=color.rgb+vec3(1.-color.a);
`).replace(`mix(mix(takePixel(at),takePixel(at+ivec2(1,0)),w.x),mix(takePixel(at+ivec2(0,1)),takePixel(at+ivec2(1,1)),w.x),w.y)`,`textureLod(source,(pixel+.5)/vec2(textureSize(source,0)),0.)`),Object.freeze([]),Object.freeze([]),Object.freeze([]);let D=(e,t)=>({x:e.x-t.x,y:e.y-t.y}),O=(e,t)=>e.x*t.y-e.y*t.x;function k(e){let{x:t,y:n,width:r,height:i}=e;return[{x:t,y:n},{x:t+r,y:n},{x:t+r,y:n+i},{x:t,y:n+i}]}function A(e){let t=e.map((t,n)=>O(D(e[(n+1)%4],t),D(e[(n+2)%4],e[(n+1)%4])));if(e.some(e=>!Number.isFinite(e.x)||!Number.isFinite(e.y))||!(t.every(e=>e>.002)||t.every(e=>e<-.002)))throw Error(`角が交差したか、角同士が近すぎます。四隅を順に並べてください。`)}function j(e){let[t,n,r,i,a,o,s,c,l]=e,u=[a*l-o*c,r*c-n*l,n*o-r*a,o*s-i*l,t*l-r*s,r*i-t*o,i*c-a*s,n*s-t*c,t*a-n*i],d=t*u[0]+n*u[3]+r*u[6];if(Math.abs(d)<1e-12||!Number.isFinite(d))throw Error(`元に戻せない遠近変形です。`);return u}function M(e,t,n){let[r,i,a,o,s,c,l,u,d]=e,f=l*t+u*n+d;return Math.abs(f)<1e-10?{x:1/0,y:1/0}:{x:(r*t+i*n+a)/f,y:(o*t+s*n+c)/f}}function ee(e,t,n){A(t);let[r,i,a,o]=t,s=D(i,r),c=D(o,r),l=D(D(a,o),s),u=Math.min(...t.map(e=>e.x))-1,d=Math.max(...t.map(e=>e.x))+1,f=Math.min(...t.map(e=>e.y))-1,p=Math.max(...t.map(e=>e.y))+1,m={x:-1/0,y:-1/0},h=(t,n)=>({x:e.x+t*e.width,y:e.y+n*e.height}),g=(t,n)=>({x:(t-e.x)/e.width,y:(n-e.y)/e.height}),_=(e,t)=>e<u||e>d||t<f||t>p;if(n!==`free`){let t=D(i,a),n=D(o,a),y=O(t,n),b=O(l,n)/y,x=O(t,l)/y;if([1+b,1+x,1+b+x].some(e=>e<=1e-8))throw Error(`遠近変形が消失点をまたいでいます。`);let S=[s.x+b*i.x,c.x+x*o.x,r.x,s.y+b*i.y,c.y+x*o.y,r.y,b,x,1],C={kind:`projective`,matrix:j(S),box:e,minX:u,minY:f,maxX:d,maxY:p},[w,T,E,k,A,ee,N,P,F]=C.matrix,te=()=>{let[t,n,r,i,a,o,s,c]=S;return[t/e.width,i/e.width,0,s/e.width,n/e.height,a/e.height,0,c/e.height,0,0,1,0,r-t*e.x/e.width-n*e.y/e.height,o-i*e.x/e.width-a*e.y/e.height,0,1-s*e.x/e.width-c*e.y/e.height]};function v(t,n,r,i=!0,a){let o=a?.xx??new Float64Array(n),s=a?.yy??new Float64Array(n),c=t,l=n;if(i){for(;c<l&&(c+.5)*r<u;)c++;for(;l>c&&(l-.5)*r>d;)l--;o.fill(-1/0,t,c),s.fill(-1/0,t,c),o.fill(-1/0,l,n),s.fill(-1/0,l,n)}return{xx:o,yy:s,fill:t=>{if(i&&(t<f||t>p)){o.fill(-1/0,c,l),s.fill(-1/0,c,l);return}let n=T*t,a=A*t,u=P*t;for(let t=c;t<l;t++){let i=(t+.5)*r,c=N*i+u+F;if(Math.abs(c)<1e-10){o[t]=s[t]=-1/0;continue}o[t]=e.x+(w*i+n+E)/c*e.width,s[t]=e.y+(k*i+a+ee)/c*e.height}}}}return{cssMatrix:te,forward:(e,t)=>{let n=g(e,t);return M(S,n.x,n.y)},inverse:Object.assign((e,t,n=!0)=>{if(n&&_(e,t))return m;let r=N*e+P*t+F;return Math.abs(r)<1e-10?h(1/0,1/0):h((w*e+T*t+E)/r,(k*e+A*t+ee)/r)},{projection:C,rows:v,denominator:(e,t)=>N*e+P*t+F})}}let y={kind:`free`,box:e,minX:u,minY:f,maxX:d,maxY:p,matrix:[r.x,r.y,s.x,s.y,c.x,c.y,l.x,l.y,0]},b=(e,t)=>({x:r.x+s.x*e+c.x*t+l.x*e*t,y:r.y+s.y*e+c.y*t+l.y*e*t});return{forward:(e,t)=>{let n=g(e,t);return b(n.x,n.y)},inverse:Object.assign((e,t,n=!0)=>{if(n&&_(e,t))return m;let i=.5,a=.5;for(let n=0;n<14;n++){let n=r.x+s.x*i+c.x*a+l.x*i*a-e,o=r.y+s.y*i+c.y*a+l.y*i*a-t;if(Math.abs(n)+Math.abs(o)<1e-6)return h(i,a);let u=s.x+l.x*a,d=s.y+l.y*a,f=c.x+l.x*i,p=c.y+l.y*i,g=u*p-d*f;if(Math.abs(g)<1e-10)return m;i-=(n*p-o*f)/g,a-=(u*o-d*n)/g}return m},{projection:y})}}function N(e,t=2e6,n,r){let i=/* @__PURE__ */ new Map,a=/* @__PURE__ */ new Map,o={left:1/0,top:1/0,right:-1/0,bottom:-1/0},s=0;for(let c of e)for(let e=0;e<c.points.length;e++){let l=c.points[e],u=c.points[e-1]??l,d=c.radius*Math.max(.2,Math.sqrt(l.pressure)),f=l.x-u.x,p=l.y-u.y;o.left=Math.min(o.left,l.x-d),o.top=Math.min(o.top,l.y-d),o.right=Math.max(o.right,l.x+d),o.bottom=Math.max(o.bottom,l.y+d);let m=Math.min(1,d*.25/Math.max(1,Math.hypot(f,p))),h={x:l.x,y:l.y,dx:f*m,dy:p*m,r:d,amount:c.strength*l.pressure,mode:c.mode},g=c.mode===`protect`||c.mode===`unprotect`?a:i,_=g===i?n:r;for(let e=Math.floor((l.y-d)/96);e<=Math.floor((l.y+d)/96);e++){if(_){let t=_.get(e);t?t.push(h):_.set(e,[h])}for(let n=Math.floor((l.x-d)/96);n<=Math.floor((l.x+d)/96);n++){if(++s>t)return null;let r=n+`,`+e,i=g.get(r);i?i.push(h):g.set(r,[h])}}}return{cells:i,protection:a,bounds:o,cellsUsed:s}}let P=(e,t,n)=>(t.x-e.x)*(n.y-e.y)-(t.y-e.y)*(n.x-e.x);function F(e,t=3,n=3){return{kind:`grid`,columns:t,rows:n,points:Array.from({length:t*n},(r,i)=>({x:e.x+e.width*(i%t)/(t-1),y:e.y+e.height*Math.floor(i/t)/(n-1),fixed:!1}))}}function te(e,t){let n=[],r=[...t.points],i;if(t.kind===`grid`){let{columns:r,rows:a}=t;i=[...F(e,r,a).points];for(let e=0;e<a-1;e++)for(let t=0;t<r-1;t++){let i=e*r+t,a=i+1,o=i+r,s=o+1;n.push([i,a,s],[i,s,o])}}else{i=[...t.source];let a=i.length,o={x:e.x+e.width/2,y:e.y+e.height/2},s=0,c=0,l=0;for(let e=0;e<a;e++){let n=(e+1)%a,r=t.source[e],i=t.source[n],o=t.points[e],u=t.points[n],d=Math.hypot(r.x-i.x,r.y-i.y);s+=d,c+=d*(o.x-r.x+u.x-i.x)/2,l+=d*(o.y-r.y+u.y-i.y)/2}i.push(o),r.push({x:o.x+c/s,y:o.y+l/s});for(let e=0;e<a;e++)n.push([e,(e+1)%a,a])}for(let e of n){let t=r[e[0]],n=r[e[1]],i=r[e[2]];if(!Number.isFinite(t.x+t.y+n.x+n.y+i.x+i.y)||P(t,n,i)<=1e-4)throw Error(`網目が折り重なりました。点を戻して、面が裏返らない形にしてください。`)}L(t.kind===`cage`?r.slice(0,-1):I(r,t.columns,t.rows));let a=(e,t)=>[e[t[0]],e[t[1]],e[t[2]]];return n.map(e=>({source:a(i,e),target:a(r,e)}))}function I(e,t,n){let r=[];for(let n=0;n<t-1;n++)r.push(e[n]);for(let i=0;i<n-1;i++)r.push(e[i*t+t-1]);for(let i=t-1;i>0;i--)r.push(e[(n-1)*t+i]);for(let i=n-1;i>0;i--)r.push(e[i*t]);return r}function L(e){for(let t=0;t<e.length;t++)for(let n=t+2;n<e.length;n++){if(t===0&&n===e.length-1)continue;let r=e[t],i=e[(t+1)%e.length],a=e[n],o=e[(n+1)%e.length];if(!(Math.max(r.x,i.x)<Math.min(a.x,o.x)||Math.max(a.x,o.x)<Math.min(r.x,i.x)||Math.max(r.y,i.y)<Math.min(a.y,o.y)||Math.max(a.y,o.y)<Math.min(r.y,i.y))&&P(r,i,a)*P(r,i,o)<=0&&P(a,o,r)*P(a,o,i)<=0)throw Error(`外周が交差しました。点の並び順を確認してください。`)}}new Uint8Array(new Uint32Array([1]).buffer)[0],Float64Array.from({length:256},(e,t)=>t/255);let R=[3,7,8,9];function z(e){return Uint8Array.from({length:256},(t,n)=>Math.round(255-(e.inverted?n:255-n)*e.density))}function B(e,t){let n=e.tiles[t];return n===void 0?255:n.length===2?parseInt(n,16):p(e.tiles,t)}function V(e,t,n){let r=new Uint8Array(t*n);if(!e.enabled||!e.density)return r.fill(255);if(e.shape===`pixels`&&e.scaleX===1&&e.scaleY===1&&Number.isSafeInteger(e.x)&&Number.isSafeInteger(e.y)){let i=z(e),a=Math.floor(-e.x/64),o=Math.floor(-e.y/64);for(let s=o,c=o*64+e.y;c<n;s++,c+=64)for(let o=a,l=a*64+e.x;l<t;o++,l+=64){let a=B(e,o+`,`+s),u=Math.max(0,-l),d=Math.min(64,t-l);for(let o=Math.max(0,-c);o<Math.min(64,n-c);o++){let n=(c+o)*t+l;if(typeof a==`number`)r.fill(i[a],n+u,n+d);else if(e.density===1&&!e.inverted)r.set(a.subarray(o*64+u,o*64+d),n+u);else for(let e=u;e<d;e++)r[n+e]=i[a[o*64+e]]}}return r}for(let i=0;i<n;i+=128)for(let a=0;a<t;a+=128){let o=y(e,a/128+`,`+i/128),s=Math.min(t-a,128),c=Math.min(n-i,128);for(let e=0;e<c;e++){let n=(i+e)*t+a;typeof o==`number`?r.fill(o,n,n+s):r.set(o.subarray(e*128,e*128+s),n)}}return r}function ne(e,t,n,r){if(r&&e.shape===`pixels`){let{x:r,y:i,scaleX:a,scaleY:o}=e,s=Math.floor(-r/a),c=Math.floor(-i/o),l=Math.ceil((t-r)/a)-s,u=Math.ceil((n-i)/o)-c;if(l>0&&u>0&&l*u<=t*n&&Math.max(l,u)<=Math.max(t,n))return{width:l,height:u,x:r+s*a,y:i+c*o,w:l*a,h:u*o,pixels:V({...e,x:-s,y:-c,scaleX:1,scaleY:1},l,u)}}return{width:t,height:n,x:0,y:0,w:t,h:n,pixels:V(e,t,n)}}let H=131072,re={restore:0,push:1,twist:2,expand:3,pinch:4,protect:5,unprotect:6};function U(){let e=/* @__PURE__ */ new Float32Array;return t=>{let n=N(t,H/2);if(!n)return;let{cells:r,protection:i,bounds:a,cellsUsed:o}=n,s=o?Math.floor(a.left/96):0,c=o?Math.floor(a.top/96):0,l=o?Math.floor(a.right/96)-s+1:1,u=o?Math.floor(a.bottom/96)-c+1:1,d=l*u+2*o;if(d>H||!Number.isSafeInteger(d))return;let f=Math.ceil(d/256);e.length<f*1024&&(e=new Float32Array(f*1024));let p=l*u*4;function m(t,n){if(e[n]=p/4,e[n+1]=t?.length??0,t)for(let n of t)e[p++]=n.x,e[p++]=n.y,e[p++]=1/(n.r*n.r),e[p++]=n.amount,e[p++]=n.dx,e[p++]=n.dy,e[p++]=re[n.mode],e[p++]=0}for(let e=0,t=0;e<u;e++)for(let n=0;n<l;n++,t+=4){let a=s+n+`,`+(c+e),o=r.get(a),l=i.get(a);if((o?.length??0)+(l?.length??0)>128)return;m(o,t),m(l,t+2)}return{x:s,y:c,w:l,h:u,rows:f,bounds:a,values:e.subarray(0,f*1024)}}}let W=`uniform highp sampler2D field;
uniform ivec4 grid;
uniform bool reveal;
vec4 entry(int i){
  return texelFetch(field,ivec2(i&255,i>>8),0);
}
ivec4 bucket(vec2 p){
  ivec2 loc=ivec2(floor(p/96.0))-grid.xy;
  if(any(lessThan(loc,ivec2(0)))||any(greaterThanEqual(loc,grid.zw)))return ivec4(0);
  return ivec4(entry(loc.y*grid.z+loc.x));
}
float amount(vec4 dab,vec2 delta){
  float f=max(0.0,1.0-dot(delta,delta)*dab.z);
  return f*f*dab.w;
}
float protection(vec2 p,ivec2 range){
  float value=0.0;
  for(int i=0;i<range.y;i++){
    int at=range.x+2*i;
    vec4 dab=entry(at);
    float a=amount(dab,p-dab.xy);
    value=entry(at+1).z==5.0?max(value,a):value*(1.0-a);
  }
  return value;
}
vec2 displace(vec2 p,out float guard){
  ivec4 cell=bucket(p);
  guard=protection(p,cell.zw);
  if(guard>=0.999||cell.y==0)return p;
  vec2 shift=vec2(0.0);
  for(int i=0;i<cell.y;i++){
    int at=cell.x+2*i;
    vec4 dab=entry(at);
    vec2 delta=p-dab.xy;
    float a=amount(dab,delta);
    if(a==0.0)continue;
    vec4 action=entry(at+1);
    int mode=int(action.z);
    if(mode==0)shift*=1.0-a;
    else if(mode==1)shift-=action.xy*a;
    else if(mode==2)shift+=vec2(-delta.y,delta.x)*(0.18*a);
    else shift+=delta*(a*(mode==3?-0.18:0.18));
  }
  float dst=protection(p+shift,bucket(p+shift).zw);
  return p+shift*(1.0-max(guard,dst));
}`,G=e=>`#version 300 es
precision highp float;
precision highp int;
uniform sampler2D picture;
uniform vec4 crop;
uniform int method;
uniform mat3 inverseMap;
uniform sampler2D coverage;
uniform sampler2D clipping;
${R.map((e,t)=>`uniform sampler2D upper${t};`).join(`
`)}
uniform sampler2D fixedLayer;
uniform sampler2D cutMask;
uniform int fixedKind;
uniform vec2 documentSize;
uniform vec2 footprint[${R.length+1}];
uniform int maskKind;
uniform vec4 maskBox;
uniform bool clipped;
uniform int following;
uniform float opacity;
uniform vec4 box;
uniform vec2 a,ab,ad,bend;
in vec2 pixel;
in vec2 original;
out vec4 color;
${e?W:``}
void main(){
  vec2 pos=original;
  ${e?`float guard=0.0;if(method==3)pos=displace(pixel,guard);`:``}
  if(method==2){
    vec3 q=inverseMap*vec3(pixel,1.0);
    pos=q.xy/q.z;
  }
  if(method==1){
    // Invert the same bilinear patch as quadrilateralMapping. Interpolating
    // UVs on the two triangles alone would leave a diagonal kink.
    // Eliminate v with a cross product. Strict convexity makes the
    // Jacobian sign constant, selecting a unique root even on a flip.
    // The conjugate form avoids loss of precision near a parallelogram.
    vec2 p=pixel-a;
    float det0=ab.x*ad.y-ab.y*ad.x;
    float A=ab.y*bend.x-ab.x*bend.y;
    float B=p.x*bend.y-p.y*bend.x-det0;
    float C=p.x*ad.y-p.y*ad.x;
    float root=-sign(det0)*sqrt(max(0.0,B*B-4.0*A*C));
    float u=B*root>=0.0?-2.0*C/(B+root):(root-B)/(2.0*A);
    vec2 dv=ad+bend*u;
    float v=dot(p-ab*u,dv)/dot(dv,dv);
    // One correction handles cancellation near a strongly pinched edge.
    vec2 du=ab+bend*v,err=ab*u+dv*v-p;
    float det=du.x*dv.y-du.y*dv.x;
    if(abs(det)<1e-10)discard;
    vec2 uv=vec2(u,v)-vec2(err.x*dv.y-err.y*dv.x,du.x*err.y-du.y*err.x)/det;
    pos=box.xy+box.zw*uv;
  }
  vec2 uv=(pos-crop.xy)/crop.zw;
  color=texture(picture,uv);
  if(any(lessThan(uv,vec2(0.0)))||any(greaterThan(uv,vec2(1.0))))color=vec4(0.0);
  vec2 sheet=pixel/documentSize;
  if(fixedKind!=0){
    if(method<0)color=vec4(0.0);
    vec4 base=texture(fixedLayer,sheet);
    // A cut-out canvas already includes the unselected fraction. At a
    // feathered edge, use the uncovered fraction from the final sampler.
    float available=fixedKind==2?1.0-texture(cutMask,sheet).r:1.0;
    if(available>0.0)color+=base*min(1.0,(1.0-color.a)/available);
  }
  ${e?`if(guard>0.0&&reveal)color=mix(color,vec4(40.0,145.0,240.0,255.0)/255.0,guard*0.43);`:``}
  if(maskKind!=0)color*=texture(coverage,maskKind==1?(pos-maskBox.xy)/maskBox.zw:sheet).r;
  if(clipped)color*=texture(clipping,sheet*footprint[0]).a;
  if(following>0){
    color*=opacity;
    float baseAlpha=color.a;
    ${R.map((e,t)=>`if(following>${t}){
      vec4 over=texture(upper${t},sheet*footprint[${t+1}])*baseAlpha;
      color=over+color*(1.0-over.a);
    }`).join(`
`)}
  }
}`,K=`#version 300 es
precision highp float;
precision highp int;
in vec2 pixel;
uniform vec4 crop;
uniform sampler2D picture;
out vec4 color;
${W}
void main(){
  float guard;
  vec2 uv=(displace(pixel,guard)-crop.xy)/crop.zw;
  color=texture(picture,uv);
  if(any(lessThan(uv,vec2(0.0)))||any(greaterThan(uv,vec2(1.0))))color=vec4(0.0);
  if(guard>0.0&&reveal)color=mix(color,vec4(40.0,145.0,240.0,255.0)/255.0,guard*0.43);
}`;function q(e,t){let n=e.createProgram();if(!n)return;let r=t===`simple`?`#version 300 es
precision highp float;
in vec2 original;
uniform vec4 crop;
uniform sampler2D picture;
out vec4 color;
void main(){
  vec2 uv=(original-crop.xy)/crop.zw;
  color=texture(picture,uv);
  if(any(lessThan(uv,vec2(0.0)))||any(greaterThan(uv,vec2(1.0))))color=vec4(0.0);
}`:t===`brush`?K:G(t===`field`);for(let[t,i]of[[e.VERTEX_SHADER,`#version 300 es
layout(location=0) in vec2 target;
layout(location=1) in vec2 source;
uniform vec4 view;
out vec2 pixel;
out vec2 original;
void main(){
  pixel=target;
  original=source;
  vec2 screen=(target-view.xy)/view.zw;
  gl_Position=vec4(2.0*screen.x-1.0,1.0-2.0*screen.y,0.0,1.0);
}`],[e.FRAGMENT_SHADER,r]]){let r=e.createShader(t);if(!r){e.deleteProgram(n);return}e.shaderSource(r,i),e.compileShader(r),e.attachShader(n,r),e.deleteShader(r)}if(e.linkProgram(n),!e.getProgramParameter(n,e.LINK_STATUS)){e.deleteProgram(n);return}let i=r=>t===`simple`&&r!==`view`&&r!==`crop`?null:e.getUniformLocation(n,r);return{program:n,view:i(`view`),crop:i(`crop`),method:i(`method`),inverse:i(`inverseMap`),coverage:i(`coverage`),clipping:i(`clipping`),upper:R.map((e,t)=>i(`upper`+t)),dimensions:i(`documentSize`),footprint:i(`footprint[0]`),maskKind:i(`maskKind`),maskBox:i(`maskBox`),clipped:i(`clipped`),following:i(`following`),opacity:i(`opacity`),fixedLayer:i(`fixedLayer`),cutMask:i(`cutMask`),fixedKind:i(`fixedKind`),field:i(`field`),grid:i(`grid`),reveal:i(`reveal`),box:i(`box`),a:i(`a`),ab:i(`ab`),ad:i(`ad`),bend:i(`bend`)}}function J(e){let t=new OffscreenCanvas(e?.crop?.width??e?.rw??1,e?.crop?.height??e?.rh??1),n=t.getContext(`webgl2`,{alpha:!0,depth:!1,stencil:!1,antialias:!1,premultipliedAlpha:!0});if(!n)return;let r=n.createBuffer();if(!r)return;n.bindBuffer(n.ARRAY_BUFFER,r);for(let e=0;e<2;e++)n.enableVertexAttribArray(e),n.vertexAttribPointer(e,2,n.FLOAT,!1,16,e*8);let i=n.getParameter(n.MAX_TEXTURE_SIZE),a=/* @__PURE__ */ new Map,o={canvas:t,gl:n,shader:e=>(a.has(e)||a.set(e,q(n,e)),a.get(e)),maxSize:i,owner:null};return t.addEventListener(`webglcontextlost`,e=>{e.preventDefault(),Y===o&&(Y=void 0),o.owner?.()},{once:!0}),o}let Y;function ie(e,t,n,r){let{source:i,x:a,y:o,width:s,height:c,layers:l,stationary:u,cut:d}=e,f={width:e.sourceWidth,height:e.sourceHeight},p=Y??=J(r);if(!p||p.owner||p.gl.isContextLost()||Math.max(i.width,i.height)>p.maxSize)return;let{canvas:m,gl:h}=p,g=h.createTexture();if(!g)return;let _=[g],{mask:v,clip:y,followers:b,opacity:x}=l,S=!u&&!v&&!y&&!b.length;function C(e,t){return t?S?`brush`:`field`:S&&!e?`simple`:`general`}let w=[0,0,s,c],T=()=>{E(),t()};p.owner=T;function E(){if(p&&p.owner===T){p.owner=null;for(let e of _)h.deleteTexture(e);m.width=m.height=1}}try{h.activeTexture(h.TEXTURE0),h.bindTexture(h.TEXTURE_2D,g),h.pixelStorei(h.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!0),h.texParameteri(h.TEXTURE_2D,h.TEXTURE_WRAP_S,h.CLAMP_TO_EDGE),h.texParameteri(h.TEXTURE_2D,h.TEXTURE_WRAP_T,h.CLAMP_TO_EDGE),h.texImage2D(h.TEXTURE_2D,0,h.RGBA,h.RGBA,h.UNSIGNED_BYTE,i),h.generateMipmap(h.TEXTURE_2D),h.pixelStorei(h.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!1);for(let[e,t]of[[1,v],[2,y],[5,u],[6,d],...b.map((e,t)=>[R[t],e])]){if(!t)continue;let n=h.createTexture();if(!n){E();return}if(_.push(n),h.activeTexture(h.TEXTURE0+e),h.bindTexture(h.TEXTURE_2D,n),h.texParameteri(h.TEXTURE_2D,h.TEXTURE_WRAP_S,h.CLAMP_TO_EDGE),h.texParameteri(h.TEXTURE_2D,h.TEXTURE_WRAP_T,h.CLAMP_TO_EDGE),h.texParameteri(h.TEXTURE_2D,h.TEXTURE_MIN_FILTER,h.LINEAR_MIPMAP_LINEAR),h.texParameteri(h.TEXTURE_2D,h.TEXTURE_MAG_FILTER,h.LINEAR),t instanceof ImageBitmap)h.pixelStorei(h.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!0),h.texImage2D(h.TEXTURE_2D,0,h.RGBA,h.RGBA,h.UNSIGNED_BYTE,t),h.pixelStorei(h.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!1);else if(h.pixelStorei(h.UNPACK_ALIGNMENT,1),t instanceof Uint8Array)h.texImage2D(h.TEXTURE_2D,0,h.R8,s,c,0,h.RED,h.UNSIGNED_BYTE,t);else{let e=ne(t,s,c,l.linked);w=[e.x,e.y,e.w,e.h],l.linked&&t.shape===`pixels`&&h.texParameteri(h.TEXTURE_2D,h.TEXTURE_MAG_FILTER,h.NEAREST),h.texImage2D(h.TEXTURE_2D,0,h.R8,e.width,e.height,0,h.RED,h.UNSIGNED_BYTE,e.pixels)}h.generateMipmap(h.TEXTURE_2D)}if(h.activeTexture(h.TEXTURE0),n){let e=n===`free`||n===`projective`||n===`skew`;p.shader(C(e,n===`liquify`)),S&&n===`liquify`&&p.shader(`simple`)}if(h.getError()!==h.NO_ERROR){E();return}}catch{E();return}let D=/* @__PURE__ */ new Float32Array,O=0,A=``,j=U(),M=null,N=0,P;function F(e,t,n){let r=j(e.liquify??[]);if(!r)return!1;if(M)h.activeTexture(h.TEXTURE4);else{if(M=h.createTexture(),!M)return!1;_.push(M),h.activeTexture(h.TEXTURE4),h.bindTexture(h.TEXTURE_2D,M),h.uniform1i(n.field,4),h.texParameteri(h.TEXTURE_2D,h.TEXTURE_MIN_FILTER,h.NEAREST),h.texParameteri(h.TEXTURE_2D,h.TEXTURE_MAG_FILTER,h.NEAREST)}return N<r.rows&&(N=Math.min(512,Math.max(16,r.rows,N*2)),h.texImage2D(h.TEXTURE_2D,0,h.RGBA32F,256,N,0,h.RGBA,h.FLOAT,null),h.getError()!==h.NO_ERROR)?(N=0,h.activeTexture(h.TEXTURE0),!1):(h.texSubImage2D(h.TEXTURE_2D,0,0,0,256,r.rows,h.RGBA,h.FLOAT,r.values),h.uniform4i(n.grid,r.x,r.y,r.w,r.h),h.uniform1i(n.reveal,+!!t),h.activeTexture(h.TEXTURE0),r.bounds)}function I(e,t,n){if(!p||p.owner!==T||h.isContextLost())return!1;let{left:r,top:i,w:g,d:_,rw:j,rh:N}=n,I=e.mode===`free`||e.mode===`skew`||e.mode===`projective`?e.quadrilateral:void 0,L=e.mode===`mesh-grid`||e.mode===`cage`?e.mesh:void 0,z=I?k(I.bounds):null,B=L?te(L.bounds,L.controls):[],V=e.mode===`liquify`;if(!V&&!B.length&&!I&&e.mode!==`affine`)return!1;let ne=S&&!I&&!V,H=p.shader(C(!!I,V));if(!H)return!1;if(P!==H&&(P=H,h.useProgram(H.program),h.uniform4f(H.crop,a,o,f.width,f.height),V&&h.uniform1i(H.field,M?4:0),!ne&&!(S&&V))){if(h.uniform2f(H.dimensions,s,c),h.uniform1i(H.maskKind,v?l.linked?1:2:0),v&&h.uniform4fv(H.maskBox,w),h.uniform1i(H.clipped,+!!y),y||b.length){let e=[];for(let t=0;t<=b.length;t++){let n=l.steps?.[t]??1;e.push(s/(Math.ceil(s/n)*n),c/(Math.ceil(c/n)*n))}h.uniform2fv(H.footprint,e)}h.uniform1i(H.following,b.length),h.uniform1f(H.opacity,x),h.uniform1i(H.fixedKind,u?d?2:1:0),h.uniform1i(H.coverage,+!!v),h.uniform1i(H.clipping,y?2:0),h.uniform1i(H.fixedLayer,u?5:0),h.uniform1i(H.cutMask,d?6:0),H.upper.forEach((e,t)=>h.uniform1i(e,b[t]?R[t]:0))}let re=(B.length?B.length*12:24)+(u?24:0);D.length<re&&(D=new Float32Array(re));let U=0;function W(e,t){D[U++]=e.x,D[U++]=e.y,D[U++]=t.x,D[U++]=t.y}if(u){let e=k({x:0,y:0,width:s,height:c});for(let t of[0,1,2,0,2,3])W(e[t],e[t])}let G;if(V){let n=F(e,t,H);if(!n)return!1;if(S){let e=Math.max(0,Math.floor((n.left-r)*j/g)-2),t=Math.max(0,Math.floor((n.top-i)*N/_)-2),a=Math.min(j,Math.ceil((n.right-r)*j/g)+2),o=Math.min(N,Math.ceil((n.bottom-i)*N/_)+2);(e>0||t>0||a<j||o<N)&&(G=[e,N-o,a-e,o-t])}let a=k({x:0,y:0,width:s,height:c});for(let e of[0,1,2,0,2,3])W(a[e],a[e])}else if(e.mode===`affine`){let t=e.angle*Math.PI/180,n=Math.cos(t),r=Math.sin(t),i=k({x:a,y:o,...f});for(let t of[0,1,2,0,2,3]){let a=i[t],o=(a.x-e.cx)*e.sx+(a.y-e.cy)*e.shear,s=(a.y-e.cy)*e.sy;W({x:e.cx+e.dx+n*o-r*s,y:e.cy+e.dy+r*o+n*s},a)}}else if(I&&z){let t=ee(I.bounds,I.corners,e.mode===`free`?`free`:`projective`);if(t.cssMatrix){let e=new DOMMatrix(t.cssMatrix()).inverse();h.uniformMatrix3fv(H.inverse,!1,[e.m11,e.m12,e.m14,e.m21,e.m22,e.m24,e.m41,e.m42,e.m44])}for(let e of[0,1,2,0,2,3])W(I.corners[e],z[e]);let[n,r,i,a]=I.corners,o=I.bounds;h.uniform4f(H.box,o.x,o.y,o.width,o.height),h.uniform2f(H.a,n.x,n.y),h.uniform2f(H.ab,r.x-n.x,r.y-n.y),h.uniform2f(H.ad,a.x-n.x,a.y-n.y),h.uniform2f(H.bend,i.x-a.x-r.x+n.x,i.y-a.y-r.y+n.y)}else for(let e of B)for(let t=0;t<3;t++)W(e.target[t],e.source[t]);let K=e.interpolation===`nearest`?h.NEAREST:h.LINEAR_MIPMAP_LINEAR;O!==K&&(h.texParameteri(h.TEXTURE_2D,h.TEXTURE_MIN_FILTER,K),h.texParameteri(h.TEXTURE_2D,h.TEXTURE_MAG_FILTER,K===h.NEAREST?h.NEAREST:h.LINEAR),O=K);let{crop:q}=n,J=q?.width??j,Y=q?.height??N,ie=q?.x??0,X=q?.y??0,Z=[j,N,ie,X,J,Y].join(`,`);if(Z!==A){if(m.width!==J&&(m.width=J),m.height!==Y&&(m.height=Y),h.drawingBufferWidth!==J||h.drawingBufferHeight!==Y)return E(),!1;h.viewport(-ie,X+Y-N,j,N),A=Z}h.uniform4f(H.view,r,i,g,_),h.bufferData(h.ARRAY_BUFFER,D.subarray(0,U),h.STREAM_DRAW),h.clear(h.COLOR_BUFFER_BIT),u&&(h.uniform1i(H.method,-1),h.drawArrays(h.TRIANGLES,0,6)),ne||h.uniform1i(H.method,V?3:I?e.mode===`free`?1:2:0);let Q=u?6:0;if(G){let e=p.shader(`simple`);if(!e)return!1;h.useProgram(e.program),h.uniform4f(e.crop,a,o,f.width,f.height),h.uniform4f(e.view,r,i,g,_),h.drawArrays(h.TRIANGLES,0,6),h.useProgram(H.program),G[2]>0&&G[3]>0&&(h.enable(h.SCISSOR_TEST),h.scissor(...G),h.drawArrays(h.TRIANGLES,0,6),h.disable(h.SCISSOR_TEST))}else h.drawArrays(h.TRIANGLES,Q,U/4-Q);return m.transferToImageBitmap()}return{move:I,release:E}}let X,Z=0,Q=self;function $(){X?.release(),X=void 0,Q.postMessage({session:Z,kind:`failed`})}self.onmessage=({data:e})=>{if(e.kind===`warm`){try{Y??=J()}catch{}return}if(e.kind===`open`){let{source:t,layers:n}=e.textures;try{if(X?.release(),Z=e.session,X=ie(e.textures,$,e.mode,e.view),!X)return $();Q.postMessage({session:Z,kind:`ready`})}catch{$()}finally{t.close(),e.textures.stationary?.close(),n.clip?.close();for(let e of n.followers)e.close()}return}if(e.session===Z){if(e.kind===`close`){X?.release(),X=void 0;return}try{let t=X?.move(e.pose,e.protection,e.view);if(!t){Q.postMessage({session:Z,kind:`fallback`});return}Q.postMessage({session:Z,kind:`picture`,bitmap:t},[t])}catch{$()}}}})();