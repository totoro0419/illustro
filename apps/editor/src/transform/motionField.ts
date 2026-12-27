import type {LiquifyStroke} from '@illustro/core';

// 256 x 512 RGBA32F. Keep one header per occupied-grid position, one
// pair of texels per dab and compact indices in original stroke order.
// The regular worker handles fields outside this scratch budget.
const capacity=256*512;
const side=96;
const kinds=['push','restore','expand','shrink','twist','protect','unprotect'];

export function motionField(){
  let values=new Float32Array(0),counts=new Int32Array(0);
  return (strokes:readonly LiquifyStroke[])=>{
    const bounds={left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity};
    let n=0;
    for(const stroke of strokes){
      n+=stroke.points.length;
      if(n>capacity/3)return;
      for(const p of stroke.points){
        const r=stroke.radius*Math.max(.2,Math.sqrt(p.pressure));
        bounds.left=Math.min(bounds.left,p.x-r);bounds.top=Math.min(bounds.top,p.y-r);
        bounds.right=Math.max(bounds.right,p.x+r);bounds.bottom=Math.max(bounds.bottom,p.y+r);
      }
    }
    if(!n)return;
    const x=Math.floor(bounds.left/side),y=Math.floor(bounds.top/side);
    const w=Math.floor(bounds.right/side)+1-x,h=Math.floor(bounds.bottom/side)+1-y;
    const cells=w*h,first=cells+2*n;
    if(!Number.isSafeInteger(cells)||cells<=0||first>capacity)return;
    if(counts.length<cells)counts=new Int32Array(cells);
    else counts.fill(0,0,cells);
    function visit(fn:(cell:number)=>void,cx:number,cy:number,r:number){
      const u0=Math.floor((cx-r)/side)-x,u1=Math.floor((cx+r)/side)-x;
      const v0=Math.floor((cy-r)/side)-y,v1=Math.floor((cy+r)/side)-y;
      for(let j=v0;j<=v1;j++)for(let i=u0;i<=u1;i++)fn(j*w+i);
    }
    let end=first,max=0;
    const count=(cell:number)=>{
      counts[cell]=counts[cell]!+1;max=Math.max(max,counts[cell]!);end++;
    };
    for(const stroke of strokes)for(const p of stroke.points){
      visit(count,p.x,p.y,stroke.radius*Math.max(.2,Math.sqrt(p.pressure)));
      if(end>capacity||max>512)return;
    }
    const rows=Math.ceil(end/256);
    if(values.length<rows*1024)values=new Float32Array(rows*1024);
    for(let i=0,at=first;i<cells;i++){
      values[4*i]=at;values[4*i+1]=counts[i]!;
      at+=counts[i]!;counts[i]=values[4*i]!;
    }
    let dab=cells;
    const index=(cell:number)=>{
      values[4*counts[cell]!]=dab;
      counts[cell]=counts[cell]!+1;
    };
    for(const stroke of strokes){
      const mode=kinds.indexOf(stroke.mode);
      if(mode<0)return;
      for(let i=0;i<stroke.points.length;i++){
        const p=stroke.points[i]!,prev=stroke.points[i-1]??p;
        const dx=p.x-prev.x,dy=p.y-prev.y;
        const r=stroke.radius*Math.max(.2,Math.sqrt(p.pressure));
        const scale=Math.min(1,r*.25/Math.max(1,Math.hypot(dx,dy)));
        const j=dab*4;
        values[j]=p.x;values[j+1]=p.y;values[j+2]=r*r;values[j+3]=stroke.strength*p.pressure;
        values[j+4]=dx*scale;values[j+5]=dy*scale;values[j+6]=mode;
        visit(index,p.x,p.y,r);
        dab+=2;
      }
    }
    return {bounds,x,y,w,h,rows,values:values.subarray(0,rows*1024)};
  };
}

export const fieldShader=`
uniform highp sampler2D field;
uniform ivec4 grid;
uniform bool reveal;
vec4 entryAt(int i){return texelFetch(field,ivec2(i%256,i/256),0);}
ivec2 spanAt(vec2 p){
  ivec2 q=ivec2(floor(p/96.0))-grid.xy;
  if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,grid.zw)))return ivec2(0);
  return ivec2(entryAt(q.x+q.y*grid.z).xy);
}
float powerAt(vec2 d,vec4 info){
  float a=max(0.0,1.0-dot(d,d)/info.z);
  return a*a*info.w;
}
float guardAt(vec2 p){
  ivec2 range=spanAt(p);float g=0.0;
  for(int i=0;i<range.y;i++){
    int at=int(entryAt(range.x+i).x);
    int kind=int(entryAt(at+1).z);
    if(kind<5)continue;
    vec4 info=entryAt(at);
    float power=powerAt(p-info.xy,info);
    g=kind==5?max(g,power):g*(1.0-power);
  }
  return g;
}
vec2 displace(vec2 p,out float coverageAtPixel){
  ivec2 range=spanAt(p);
  vec2 offset=vec2(0.0);
  coverageAtPixel=0.0;
  for(int i=0;i<range.y;i++){
    int at=int(entryAt(range.x+i).x);
    vec4 info=entryAt(at),motion=entryAt(at+1);
    vec2 d=p-info.xy;
    float power=powerAt(d,info);
    int kind=int(motion.z);
    if(kind==0)offset-=motion.xy*power;
    else if(kind==1)offset*=1.0-power;
    else if(kind==4)offset+=vec2(-d.y,d.x)*power*.18;
    else if(kind==5)coverageAtPixel=max(coverageAtPixel,power);
    else if(kind==6)coverageAtPixel*=1.0-power;
    else offset+=d*power*(kind==2?-.18:.18);
  }
  if(coverageAtPixel>=.999)return p;
  return p+offset*(1.0-max(coverageAtPixel,guardAt(p+offset)));
}
`;
