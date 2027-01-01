import {followerUnits,motionStencil} from './motionCoverage';
import type {MotionRequest,MotionView,MotionTextures} from './motionMesh';
import type {Point,Transform} from './geometry';
import {triangles} from './mesh';
import {fieldShader,motionField} from './motionField';
import {quadrilateralMapping,rectCorners} from './quadrilateral';

// One scratch context, no readback. The source is immutable for a drag and
// survives control-point changes. Only the visible output needs a framebuffer.
// Document pixels and history still come from the full-precision worker.
const vertex=`#version 300 es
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
}`;
const fragment=(field:boolean)=>`#version 300 es
precision highp float;
precision highp int;
uniform sampler2D picture;
uniform vec4 crop;
uniform int method;
uniform mat3 inverseMap;
uniform sampler2D coverage;
uniform sampler2D clipping;
${followerUnits.map((_,i)=>`uniform sampler2D upper${i};`).join('\n')}
uniform sampler2D fixedLayer;
uniform sampler2D cutMask;
uniform int fixedKind;
uniform vec2 documentSize;
uniform vec2 footprint[${followerUnits.length+1}];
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
${field?fieldShader:''}
void main(){
  vec2 pos=original;
  ${field?'float guard=0.0;if(method==3)pos=displace(pixel,guard);':''}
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
  ${field?'if(guard>0.0&&reveal)color=mix(color,vec4(40.0,145.0,240.0,255.0)/255.0,guard*0.43);':''}
  if(maskKind!=0)color*=texture(coverage,maskKind==1?(pos-maskBox.xy)/maskBox.zw:sheet).r;
  if(clipped)color*=texture(clipping,sheet*footprint[0]).a;
  if(following>0){
    color*=opacity;
    float baseAlpha=color.a;
    ${followerUnits.map((_,i)=>`if(following>${i}){
      vec4 over=texture(upper${i},sheet*footprint[${i+1}])*baseAlpha;
      color=over+color*(1.0-over.a);
    }`).join('\n')}
  }
}`;

const simple=`#version 300 es
precision highp float;
in vec2 original;
uniform vec4 crop;
uniform sampler2D picture;
out vec4 color;
void main(){
  vec2 uv=(original-crop.xy)/crop.zw;
  color=texture(picture,uv);
  if(any(lessThan(uv,vec2(0.0)))||any(greaterThan(uv,vec2(1.0))))color=vec4(0.0);
}`;

// Liquify without a mask or clipped siblings has no projective inverse or
// blend stack. Only the rectangle touched by dabs needs this shader.
const brush=`#version 300 es
precision highp float;
precision highp int;
in vec2 pixel;
uniform vec4 crop;
uniform sampler2D picture;
out vec4 color;
${fieldShader}
void main(){
  float guard;
  vec2 uv=(displace(pixel,guard)-crop.xy)/crop.zw;
  color=texture(picture,uv);
  if(any(lessThan(uv,vec2(0.0)))||any(greaterThan(uv,vec2(1.0))))color=vec4(0.0);
  if(guard>0.0&&reveal)color=mix(color,vec4(40.0,145.0,240.0,255.0)/255.0,guard*0.43);
}`;

type Variant='simple'|'brush'|'general'|'field';
function compile(gl:WebGL2RenderingContext,variant:Variant){
  const program=gl.createProgram();
  if(!program)return;
  const body=variant==='simple'?simple:variant==='brush'?brush:fragment(variant==='field');
  for(const [type,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,body]] as const){
    const shader=gl.createShader(type);
    if(!shader){gl.deleteProgram(program);return;}
    gl.shaderSource(shader,code);gl.compileShader(shader);
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
    gl.deleteProgram(program);return;
  }
  const uniform=(name:string)=>variant==='simple'&&name!=='view'&&name!=='crop'?null:gl.getUniformLocation(program,name);
  return {program,view:uniform('view'),crop:uniform('crop'),method:uniform('method'),inverse:uniform('inverseMap'),
    coverage:uniform('coverage'),clipping:uniform('clipping'),upper:followerUnits.map((_,i)=>uniform('upper'+i)),dimensions:uniform('documentSize'),
    footprint:uniform('footprint[0]'),
    maskKind:uniform('maskKind'),maskBox:uniform('maskBox'),clipped:uniform('clipped'),following:uniform('following'),opacity:uniform('opacity'),
    fixedLayer:uniform('fixedLayer'),cutMask:uniform('cutMask'),fixedKind:uniform('fixedKind'),
    field:uniform('field'),grid:uniform('grid'),reveal:uniform('reveal'),
    box:uniform('box'),a:uniform('a'),ab:uniform('ab'),ad:uniform('ad'),bend:uniform('bend')};
}

function context(view?:MotionView){
  const canvas=new OffscreenCanvas(view?.crop?.width??view?.rw??1,view?.crop?.height??view?.rh??1);
  const gl=canvas.getContext('webgl2',{alpha:true,depth:false,stencil:false,antialias:false,premultipliedAlpha:true});
  if(!gl)return;
  const buffer=gl.createBuffer();
  if(!buffer)return;
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  for(let i=0;i<2;i++){
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,2,gl.FLOAT,false,16,i*8);
  }
  const maxSize=gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  // A plain mesh needs one texture and two uniforms. Never make it wait
  // for the clip stack, quad inverse or the liquify loops to compile.
  const programs=new Map<Variant,ReturnType<typeof compile>>();
  const shader=(variant:Variant)=>{
    if(!programs.has(variant))programs.set(variant,compile(gl,variant));
    return programs.get(variant);
  };
  const state={canvas,gl,shader,maxSize,owner:null as null|(()=>void)};
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();
    if(shared===state)shared=undefined;
    state.owner?.();
  },{once:true});
  return state;
}
let shared:ReturnType<typeof context>;

function motionMesh(data:MotionTextures,onLoss:()=>void,first?:Transform['mode'],initial?:MotionView){
  const {source,x,y,width,height,layers,stationary,cut}=data;
  const sourceSize={width:data.sourceWidth,height:data.sourceHeight};
  const state=shared??=context(initial);
  if(!state||state.owner||state.gl.isContextLost()||Math.max(source.width,source.height)>state.maxSize)return;
  const {canvas,gl}=state;
  const picture=gl.createTexture();
  if(!picture)return;
  const textures=[picture];
  const {mask,clip,followers,opacity}=layers;
  const plain=!stationary&&!mask&&!clip&&!followers.length;
  function variant(quad:boolean,field:boolean):Variant{
    return field?(plain?'brush':'field'):plain&&!quad?'simple':'general';
  }
  let maskBox=[0,0,width,height];
  const lost=()=>{release();onLoss();};
  state.owner=lost;
  function release(){
    if(!state||state.owner!==lost)return;
    state.owner=null;
    for(const texture of textures)gl.deleteTexture(texture);
    canvas.width=canvas.height=1;
  }
  try{
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,picture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    for(const [i,value] of [[1,mask],[2,clip],[5,stationary],[6,cut],
      ...followers.map((f,j)=>[followerUnits[j]!,f] as const)] as const){
      if(!value)continue;
      const texture=gl.createTexture();
      if(!texture){release();return;}
      textures.push(texture);
      gl.activeTexture(gl.TEXTURE0+i);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      if(value instanceof ImageBitmap){
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,value);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
      }else{
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
        if(value instanceof Uint8Array){
          gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,width,height,0,gl.RED,gl.UNSIGNED_BYTE,value);
        }else{
          const stencil=motionStencil(value,width,height,layers.linked);
          maskBox=[stencil.x,stencil.y,stencil.w,stencil.h];
          if(layers.linked&&value.shape==='pixels')gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,stencil.width,stencil.height,0,gl.RED,gl.UNSIGNED_BYTE,stencil.pixels);
        }
      }
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    gl.activeTexture(gl.TEXTURE0);
    // Pay the compile/link and uniform queries while the first texture
    // upload is completing. The next input only updates the camera/points.
    if(first){
      const quad=first==='free'||first==='projective'||first==='skew';
      state.shader(variant(quad,first==='liquify'));
      if(plain&&first==='liquify')state.shader('simple');
    }
    if(gl.getError()!==gl.NO_ERROR){release();return;}
  }catch{release();return;}
  let vertices=new Float32Array(0),filter=0;
  let lastView='';
  const pack=motionField();
  let field:WebGLTexture|null=null,fieldHeight=0;
  type Program=NonNullable<ReturnType<typeof compile>>;
  let current:Program|undefined;
  function updateField(t:Transform,showProtection:boolean,h:Program){
    const data=pack(t.liquify??[]);
    if(!data)return false;
    if(!field){
      field=gl.createTexture();
      if(!field)return false;
      textures.push(field);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D,field);
      gl.uniform1i(h.field,4);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    }else gl.activeTexture(gl.TEXTURE4);
    if(fieldHeight<data.rows){
      fieldHeight=Math.min(512,Math.max(16,data.rows,fieldHeight*2));
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,256,fieldHeight,0,gl.RGBA,gl.FLOAT,null);
      if(gl.getError()!==gl.NO_ERROR){fieldHeight=0;gl.activeTexture(gl.TEXTURE0);return false;}
    }
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,256,data.rows,gl.RGBA,gl.FLOAT,data.values);
    gl.uniform4i(h.grid,data.x,data.y,data.w,data.h);
    gl.uniform1i(h.reveal,showProtection?1:0);
    gl.activeTexture(gl.TEXTURE0);
    return data.bounds;
  }
  function move(t:Transform,showProtection:boolean,view:MotionView){
    if(!state||state.owner!==lost||gl.isContextLost())return false;
    const {left,top,w,d,rw,rh}=view;
    const quad=t.mode==='free'||t.mode==='skew'||t.mode==='projective'?t.quadrilateral:undefined;
    const mesh=(t.mode==='mesh-grid'||t.mode==='cage')?t.mesh:undefined;
    const base=quad?rectCorners(quad.bounds):null;
    const patches=mesh?triangles(mesh.bounds,mesh.controls):[];
    const fieldMode=t.mode==='liquify';
    if(!fieldMode&&!patches.length&&!quad&&t.mode!=='affine')return false;
    const basic=plain&&!quad&&!fieldMode;
    const h=state.shader(variant(!!quad,fieldMode));
    if(!h)return false;
    if(current!==h){
      current=h;
      gl.useProgram(h.program);
      gl.uniform4f(h.crop,x,y,sourceSize.width,sourceSize.height);
      if(fieldMode)gl.uniform1i(h.field,field?4:0);
      if(!basic&&!(plain&&fieldMode)){
        gl.uniform2f(h.dimensions,width,height);
        gl.uniform1i(h.maskKind,mask?(layers.linked?1:2):0);
        if(mask)gl.uniform4fv(h.maskBox,maskBox);
        gl.uniform1i(h.clipped,clip?1:0);
        if(clip||followers.length){
          const scales:number[]=[];
          for(let i=0;i<=followers.length;i++){
            const step=layers.steps?.[i]??1;
            scales.push(width/(Math.ceil(width/step)*step),height/(Math.ceil(height/step)*step));
          }
          gl.uniform2fv(h.footprint,scales);
        }
        gl.uniform1i(h.following,followers.length);
        gl.uniform1f(h.opacity,opacity);
        gl.uniform1i(h.fixedKind,stationary?cut?2:1:0);
        gl.uniform1i(h.coverage,mask?1:0);
        gl.uniform1i(h.clipping,clip?2:0);
        gl.uniform1i(h.fixedLayer,stationary?5:0);
        gl.uniform1i(h.cutMask,cut?6:0);
        h.upper.forEach((name,j)=>gl.uniform1i(name,followers[j]?followerUnits[j]!:0));
      }
    }
    const size=(patches.length?patches.length*12:24)+(stationary?24:0);
    if(vertices.length<size)vertices=new Float32Array(size);
    let k=0;
    function put(p:Point,s:Point){vertices[k++]=p.x;vertices[k++]=p.y;vertices[k++]=s.x;vertices[k++]=s.y;}
    if(stationary){
      const rect=rectCorners({x:0,y:0,width,height});
      for(const i of [0,1,2,0,2,3])put(rect[i]!,rect[i]!);
    }
    let scissor:readonly [number,number,number,number]|undefined;
    if(fieldMode){
      const bounds=updateField(t,showProtection,h);
      if(!bounds)return false;
      if(plain){
        // Pad the footprint for texture derivatives at the last dab.
        // WebGL's scissor starts at the bottom of the output framebuffer.
        const x0=Math.max(0,Math.floor((bounds.left-left)*rw/w)-2);
        const y0=Math.max(0,Math.floor((bounds.top-top)*rh/d)-2);
        const x1=Math.min(rw,Math.ceil((bounds.right-left)*rw/w)+2);
        const y1=Math.min(rh,Math.ceil((bounds.bottom-top)*rh/d)+2);
        if(x0>0||y0>0||x1<rw||y1<rh)scissor=[x0,rh-y1,x1-x0,y1-y0];
      }
      const rect=rectCorners({x:0,y:0,width,height});
      for(const i of [0,1,2,0,2,3])put(rect[i]!,rect[i]!);
    }else if(t.mode==='affine'){
      const angle=t.angle*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
      const rect=rectCorners({x,y,...sourceSize});
      for(const i of [0,1,2,0,2,3]){
        const p=rect[i]!,u=(p.x-t.cx)*t.sx+(p.y-t.cy)*t.shear,v=(p.y-t.cy)*t.sy;
        put({x:t.cx+t.dx+c*u-s*v,y:t.cy+t.dy+s*u+c*v},p);
      }
    }else if(quad&&base){
      const map=quadrilateralMapping(quad.bounds,quad.corners,t.mode==='free'?'free':'projective');
      if(map.cssMatrix){
        const m=new DOMMatrix(map.cssMatrix()).inverse();
        gl.uniformMatrix3fv(h.inverse,false,[m.m11,m.m12,m.m14,m.m21,m.m22,m.m24,m.m41,m.m42,m.m44]);
      }
      for(const i of [0,1,2,0,2,3])put(quad.corners[i]!,base[i]!);
      const [a,b,c,d]=quad.corners,box=quad.bounds;
      gl.uniform4f(h.box,box.x,box.y,box.width,box.height);
      gl.uniform2f(h.a,a.x,a.y);gl.uniform2f(h.ab,b.x-a.x,b.y-a.y);gl.uniform2f(h.ad,d.x-a.x,d.y-a.y);
      gl.uniform2f(h.bend,c.x-d.x-b.x+a.x,c.y-d.y-b.y+a.y);
    }else for(const patch of patches)for(let i=0;i<3;i++)put(patch.target[i]!,patch.source[i]!);
    const mode=t.interpolation==='nearest'?gl.NEAREST:gl.LINEAR_MIPMAP_LINEAR;
    if(filter!==mode){
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,mode);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,mode===gl.NEAREST?gl.NEAREST:gl.LINEAR);
      filter=mode;
    }
    const {crop}=view,ow=crop?.width??rw,oh=crop?.height??rh;
    const ox=crop?.x??0,oy=crop?.y??0;
    const key=[rw,rh,ox,oy,ow,oh].join(',');
    if(key!==lastView){
      if(canvas.width!==ow)canvas.width=ow;
      if(canvas.height!==oh)canvas.height=oh;
      if(gl.drawingBufferWidth!==ow||gl.drawingBufferHeight!==oh){release();return false;}
      gl.viewport(-ox,oy+oh-rh,rw,rh);
      lastView=key;
    }
    gl.uniform4f(h.view,left,top,w,d);
    gl.bufferData(gl.ARRAY_BUFFER,vertices.subarray(0,k),gl.STREAM_DRAW);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if(stationary){
      gl.uniform1i(h.method,-1);
      gl.drawArrays(gl.TRIANGLES,0,6);
    }
    if(!basic)gl.uniform1i(h.method,fieldMode?3:quad?(t.mode==='free'?1:2):0);
    const start=stationary?6:0;
    if(scissor){
      const base=state.shader('simple');
      if(!base)return false;
      gl.useProgram(base.program);
      gl.uniform4f(base.crop,x,y,sourceSize.width,sourceSize.height);
      gl.uniform4f(base.view,left,top,w,d);
      gl.drawArrays(gl.TRIANGLES,0,6);
      gl.useProgram(h.program);
      if(scissor[2]>0&&scissor[3]>0){
        gl.enable(gl.SCISSOR_TEST);gl.scissor(...scissor);
        gl.drawArrays(gl.TRIANGLES,0,6);
        gl.disable(gl.SCISSOR_TEST);
      }
    }else gl.drawArrays(gl.TRIANGLES,start,k/4-start);
    return canvas.transferToImageBitmap();
  }
  return {move,release};
}

let active:ReturnType<typeof motionMesh>,session=0;
const output=self as unknown as {postMessage:(message:unknown,transfer?:Transferable[])=>void};
function fail(){
  active?.release();
  active=undefined;
  output.postMessage({session,kind:'failed'});
}
self.onmessage=({data}:MessageEvent<MotionRequest>)=>{
  if(data.kind==='warm'){
    try{shared??=context();}catch{/* A real open will retry or fall back. */}
    return;
  }
  if(data.kind==='open'){
    const {source,layers}=data.textures;
    try{
      active?.release();
      session=data.session;
      active=motionMesh(data.textures,fail,data.mode,data.view);
      if(!active)return fail();
      output.postMessage({session,kind:'ready'});
    }catch{fail();}
    finally{source.close();data.textures.stationary?.close();layers.clip?.close();for(const sheet of layers.followers)sheet.close();}
    return;
  }
  if(data.session!==session)return;
  if(data.kind==='close'){active?.release();active=undefined;return;}
  try{
    const bitmap=active?.move(data.pose,data.protection,data.view);
    if(!bitmap){output.postMessage({session,kind:'fallback'});return;}
    output.postMessage({session,kind:'picture',bitmap},[bitmap]);
  }catch{fail();}
};
