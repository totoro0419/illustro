import type {EffectStep} from './rasterSettings';
type Pixels=Uint8Array|Uint8ClampedArray;
const sat=(x:number)=>Math.min(1,Math.max(0,x));
const clamp=(x:number,w:number)=>x<0?0:x>=w?w-1:x;
const channel=(color:number,i:number)=>color>>(16-i*8)&255;
function noise(n:number){
  n=Math.imul(n^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)/4294967296;
}

// Sliding min/max queue keeps the source colour of the winning coverage sample.
function inkWidth(src:Pixels,w:number,h:number,r:number,paper:boolean,grow:boolean){
  const tmp=new Uint8ClampedArray(src.length),out=new Uint8ClampedArray(src.length);
  const queue=new Int32Array(Math.max(w,h)),score=new Float32Array(queue.length);
  for(const horizontal of [true,false]){
    const input=horizontal?src:tmp,target=horizontal?tmp:out;
    const stride=horizontal?4:4*w,length=horizontal?w:h;
    for(let j=0;j<(horizontal?h:w);j++){
      const start=horizontal?j*w*4:j*4;
      let first=0,last=0;
      for(let x=0;x<length+r;x++){
        if(x<length){
          const p=start+x*stride;
          const v=input[p+3]!*(paper?1-(.2126*input[p]!+.7152*input[p+1]!+.0722*input[p+2]!)/255:1);
          score[x]=grow?v:-v;
          while(last>first&&score[queue[last-1]!]!<score[x]!)last--;
          queue[last++]=x;
        }
        if(x<r)continue;
        while(queue[first]!<x-2*r)first++;
        const i=start+(x-r)*stride,k=score[queue[first]!]===score[x-r]?i:start+queue[first]!*stride;
        const pick=paper||grow?k:i;
        target[i]=input[pick]!;target[i+1]=input[pick+1]!;target[i+2]=input[pick+2]!;target[i+3]=input[k+3]!;
      }
    }
  }
  return out;
}

function soften(src:Float32Array,w:number,h:number,r:number){
  const tmp=new Float32Array(src.length);
  for(const horizontal of [true,false]){
    const input=horizontal?src:tmp,out=horizontal?tmp:src;
    const stride=horizontal?3:3*w,length=horizontal?w:h;
    for(let j=0;j<(horizontal?h:w);j++)for(let c=0;c<3;c++){
      const offset=(horizontal?j*w*3:j*3)+c;
      let total=0;
      for(let i=-r;i<length;i++){
        if(i+r<length)total+=input[offset+(i+r)*stride]!;
        if(i>r)total-=input[offset+(i-r-1)*stride]!;
        if(i>=0)out[offset+i*stride]=total/(2*r+1);
      }
    }
  }
}

// Accumulate premultiplied highlights in a bounded light buffer. Only the
// final screen blend runs on the original grid, preserving line details.
function lights(src:Pixels,width:number,height:number,step:EffectStep){
  const [a=0,b=0,c=0,d=0,e=0]=step.values;
  const scale=Math.ceil(Math.max(width,height)/768),w=Math.ceil(width/scale),h=Math.ceil(height/scale);
  const hot=new Float32Array(w*h*3),cut=step.kind==='bokeh'?b:c;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const p=4*(y*width+x);
    if(!src[p+3])continue;
    const bright=.2126*src[p]!+.7152*src[p+1]!+.0722*src[p+2]!;
    if(bright<=cut)continue;
    const i=3*(Math.floor(y/scale)*w+Math.floor(x/scale));
    const amount=(bright-cut)/(255-cut)*src[p+3]!/(255*scale*scale);
    for(let k=0;k<3;k++)hot[i+k]=hot[i+k]!+amount*src[p+k]!;
  }
  const glow=new Float32Array(hot.length);
  if(step.kind==='bloom'){
    for(const f of [.22,.55,1]){
      soften(hot,w,h,Math.max(1,Math.round(b*f/scale)));
      for(let i=0;i<hot.length;i++)glow[i]=glow[i]!+hot[i]!*a/300;
    }
  }else if(step.kind==='rays'){
    const cx=(w-1)*d/100,cy=(h-1)*e/100;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=3*(y*w+x);
      for(let t=0;t<24;t++){
        const f=a*t/2400;
        const q=3*(Math.round(y+(cy-y)*f)*w+Math.round(x+(cx-x)*f));
        for(let k=0;k<3;k++)glow[i+k]=glow[i+k]!+hot[q+k]!*b/2400;
      }
    }
    soften(glow,w,h,1);
  }else{
    // One emitter per highlight cell bounds work even on solid white.
    const r=Math.max(1,Math.round(a/scale)),size=Math.max(1,Math.round(r*Math.sqrt(65/c)));
    for(let top=0;top<h;top+=size)for(let left=0;left<w;left+=size){
      let at=-1,best=0;
      for(let y=top;y<Math.min(top+size,h);y++)for(let x=left;x<Math.min(left+size,w);x++){
        const i=(y*w+x)*3,score=(hot[i]!+hot[i+1]!+hot[i+2]!)*(.6+.4*noise(i));
        if(score>best){at=i;best=score;}
      }
      if(at<0)continue;
      const u=at/3%w,v=Math.floor(at/3/w),radius=r*(.62+.38*noise(at+31));
      for(let y=Math.max(v-r,0);y<=Math.min(v+r,h-1);y++)for(let x=Math.max(u-r,0);x<=Math.min(u+r,w-1);x++){
        const distance=Math.sqrt((x-u)**2+(y-v)**2)/radius;
        if(distance>1)continue;
        const i=(y*w+x)*3,f=(.26+.25*distance**8)*sat((1-distance)*radius+.5);
        for(let k=0;k<3;k++)glow[i+k]=glow[i+k]!+f*hot[at+k]!;
      }
    }
  }
  const out=new Uint8ClampedArray(src);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const p=4*(y*width+x);
    if(!src[p+3])continue;
    const u=Math.max(0,(x+.5)/scale-.5),v=Math.max(0,(y+.5)/scale-.5);
    const ix=Math.floor(u),iy=Math.floor(v),fx=u-ix,fy=v-iy;
    const i=(iy*w+ix)*3,dx=ix<w-1?3:0,dy=iy<h-1?w*3:0;
    for(let k=0;k<3;k++){
      const q=i+k;
      const light=(glow[q]!*(1-fx)+glow[q+dx]!*fx)*(1-fy)+(glow[q+dy]!*(1-fx)+glow[q+dy+dx]!*fx)*fy;
      out[p+k]=src[p+k]!+(255-src[p+k]!)*light/255;
    }
  }
  return out;
}

export function finish(src:Pixels,w:number,h:number,step:EffectStep){
  const [a=0,b=0,c=0,d=0,e=0]=step.values,kind=step.kind;
  if(kind==='thin'||kind==='thicken')return inkWidth(src,w,h,a,!!b,kind==='thicken');
  if(kind==='bloom'||kind==='rays'||kind==='bokeh')return lights(src,w,h,step);
  const out=new Uint8ClampedArray(src),angle=(kind==='fringe'?b:a)*Math.PI/180;
  const cos=Math.cos(angle),sin=Math.sin(angle),span=Math.abs(cos)*w+Math.abs(sin)*h;
  for(let y=0;y<h;y++){
    const seed=(Math.floor(y/b)+d*11003)|0;
    const shift=kind==='glitch'&&noise(seed+9)<c/100?Math.round(a*(noise(seed+37)*2-1)):0;
    if(kind==='glitch'&&!shift)continue;
    for(let x=0;x<w;x++){
      const p=4*(y*w+x);
      if(kind==='fringe'||kind==='glitch'){
        const u=e?(x-c*(w-1)/100)/Math.max(w,h)*2:1,v=e?(y-d*(h-1)/100)/Math.max(w,h)*2:0;
        const dx=kind==='glitch'?Math.round(shift*.35):Math.round((cos*u-sin*v)*a);
        const dy=kind==='glitch'?0:Math.round((sin*u+cos*v)*a);
        const center=(y*w+clamp(x+shift,w))*4;
        out[p+3]=src[center+3]!;out[p+1]=src[center+1]!;
        for(let k=0;k<3;k+=2){
          const q=(clamp(y+dy*(1-k),h)*w+clamp(x+shift+dx*(1-k),w))*4;
          const f=src[q+3]!/255;
          out[p+k]=src[center+k]!*(1-f)+src[q+k]!*f;
        }
        continue;
      }
      if(!src[p+3])continue;
      if(kind==='rimLight'){
        let light=0;
        for(let t=1;t<=6;t++){
          const u=x+Math.round(c*cos*t/6),v=y+Math.round(c*sin*t/6);
          light+=1-(u>=0&&u<w&&v>=0&&v<h?src[4*(v*w+u)+3]!/255:0);
        }
        for(let k=0;k<3;k++)out[p+k]=src[p+k]!+(255-src[p+k]!)*channel(b,k)/255*light/6;
      }else if(kind==='vignette'){
        const dist=Math.sqrt(2*(((x+.5)/w-c/100)**2+((y+.5)/h-d/100)**2));
        const t=sat((dist*100-b)/(100-b)),f=1-t*t*(3-2*t)*a/100;
        for(let k=0;k<3;k++)out[p+k]=src[p+k]!*f;
      }else{
        const pos=.5+((x+.5-w/2)*cos+(y+.5-h/2)*sin)/span;
        const f=sat((pos*100-b)/(100-b))*d/100;
        for(let k=0;k<3;k++)out[p+k]=src[p+k]!*(1-f)+channel(c,k)*f;
      }
    }
  }
  return out;
}
