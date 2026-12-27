import type {LiquifyStroke} from '@illustro/core';
import {bucketSize,liquifyBuckets,type Dab} from './liquify';

// One texel per occupied bucket rectangle entry, then two per intersecting
// dab, in application order. Bound both the upload (2 MiB) and work per
// fragment. For longer strokes the exact CPU preview remains available.
const capacity=131072,perCell=128;
const modes={restore:0,push:1,twist:2,expand:3,pinch:4,protect:5,unprotect:6};

export function motionField(){
  let storage=new Float32Array(0);
  return (strokes:readonly LiquifyStroke[])=>{
    const grid=liquifyBuckets(strokes,capacity/2);
    if(!grid)return;
    const {cells,protection,bounds,cellsUsed}=grid;
    const x=cellsUsed?Math.floor(bounds.left/bucketSize):0,y=cellsUsed?Math.floor(bounds.top/bucketSize):0;
    const w=cellsUsed?Math.floor(bounds.right/bucketSize)-x+1:1;
    const h=cellsUsed?Math.floor(bounds.bottom/bucketSize)-y+1:1;
    const count=w*h+2*cellsUsed;
    if(count>capacity||!Number.isSafeInteger(count))return;
    const rows=Math.ceil(count/256);
    if(storage.length<rows*1024)storage=new Float32Array(rows*1024);
    let offset=w*h*4;
    function write(list:Dab[]|undefined,index:number){
      storage[index]=offset/4;
      storage[index+1]=list?.length??0;
      if(!list)return;
      for(const dab of list){
        storage[offset++]=dab.x;storage[offset++]=dab.y;
        storage[offset++]=1/(dab.r*dab.r);storage[offset++]=dab.amount;
        storage[offset++]=dab.dx;storage[offset++]=dab.dy;
        storage[offset++]=modes[dab.mode];storage[offset++]=0;
      }
    }
    for(let j=0,index=0;j<h;j++)for(let i=0;i<w;i++,index+=4){
      const key=(x+i)+','+(y+j),paint=cells.get(key),guard=protection.get(key);
      if((paint?.length??0)+(guard?.length??0)>perCell)return;
      write(paint,index);
      write(guard,index+2);
    }
    return {x,y,w,h,rows,bounds,values:storage.subarray(0,rows*1024)};
  };
}

export const fieldShader=`uniform highp sampler2D field;
uniform ivec4 grid;
uniform bool reveal;
vec4 entry(int i){
  return texelFetch(field,ivec2(i&255,i>>8),0);
}
ivec4 bucket(vec2 p){
  ivec2 loc=ivec2(floor(p/${bucketSize}.0))-grid.xy;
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
}`;
