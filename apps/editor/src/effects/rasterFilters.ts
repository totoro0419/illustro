import {finish} from './finish';
import {gaussianRows} from './gaussian';
import {samplePixelMask} from '@illustro/brush-rt';
import {curveFromLegacy,curveTable} from './toneCurve';
import {applyColorTable,applyDisplacement,readEffectImageChannels} from './imageEffectResources';
import {readEffectSteps,type EffectStep,type RasterEffect} from './rasterSettings';

type Bytes=Uint8Array|Uint8ClampedArray;
const clip=(value:number,min=0,max=255)=>Math.min(max,Math.max(min,value));
const luminance=(r:number,g:number,b:number)=>.2126*r+.7152*g+.0722*b;
const wrap=(v:number,n:number)=>((v%n)+n)%n;
const byte=(values:Bytes,i:number)=>values[i]??0;
const rgb24=(color:number)=>[color>>16&255,color>>8&255,color&255];

function writeAverage(out:Uint8ClampedArray,i:number,r:number,g:number,b:number,a:number,count:number,alpha?:number){
  out[i+3]=alpha??a/count;
  if(a>0&&out[i+3]){
    out[i]=r/a;out[i+1]=g/a;out[i+2]=b/a;
  }
}

function blurAxis(source:Bytes,width:number,height:number,radius:number,vertical:boolean,gaussian:boolean){
  if(radius===0)return source;
  const out=new Uint8ClampedArray(source.length);
  const length=vertical?height:width,lines=vertical?width:height,stride=vertical?width*4:4,advance=vertical?4:width*4;
  const range=gaussian?Math.max(1,Math.ceil(radius)):radius;
  const weights=gaussian?Array.from({length:range*2+1},(_,i)=>Math.exp(-.5*((i-range)/(radius/3))**2)):null;
  const total=weights?.reduce((sum,w)=>sum+w,0)??range*2+1;
  for(let line=0;line<lines;line++){
    const base=line*advance;
    let r=0,g=0,b=0,a=0;
    const add=(position:number,weight:number)=>{
      const i=base+clip(position,0,length-1)*stride,w=byte(source,i+3)*weight;
      r+=byte(source,i)*w;g+=byte(source,i+1)*w;b+=byte(source,i+2)*w;a+=w;
    };
    if(!weights)for(let d=-range;d<=range;d++)add(d,1);
    for(let pos=0;pos<length;pos++){
      if(weights){
        r=g=b=a=0;
        for(let d=-range;d<=range;d++)add(pos+d,weights[d+range]!);
      }
      writeAverage(out,base+pos*stride,r,g,b,a,total);
      if(!weights){add(pos-range,-1);add(pos+range+1,1);}
    }
  }
  return out;
}
function blur(source:Bytes,width:number,height:number,rx:number,ry:number,gaussian:boolean){
  if(gaussian&&rx===ry&&rx>0&&Number.isInteger(rx))return gaussianRows(source,width,height,rx);
  return blurAxis(blurAxis(source,width,height,rx,false,gaussian),width,height,ry,true,gaussian);
}
function keepAlpha(result:Bytes,source:Bytes){
  const out=result!==source&&result instanceof Uint8ClampedArray?result:new Uint8ClampedArray(result);
  for(let i=0;i<out.length;i+=4){
    out[i+3]=byte(source,i+3);
    if(!out[i+3])out.fill(0,i,i+3);
  }
  return out;
}
function sampledBlur(source:Bytes,width:number,height:number,step:EffectStep){
  const [amount=0,p1=0,p2=0,mode=0,protect=0]=step.values;
  if(!amount)return source;
  const out=new Uint8ClampedArray(source.length),motion=step.kind==='motion';
  const angle=p1*Math.PI/180,dx=Math.cos(angle)*amount,dy=Math.sin(angle)*amount;
  const cx=p1/100*(width-1),cy=p2/100*(height-1),protection=protect/100*Math.min(width,height)/2;
  const count=motion?Math.min(65,Math.ceil(amount)+1):25;
  const taps=Array.from({length:count},(_,j)=>{
    const position=j/(count-1)-(motion&&p2?0:.5);
    const angle=position*amount/100*Math.PI,scale=1+position*amount/100;
    return {position,cos:Math.cos(angle),sin:Math.sin(angle),scale};
  });
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4,ox=x-cx,oy=y-cy;
    if(!motion&&ox*ox+oy*oy<=protection*protection){out.set(source.subarray(i,i+4),i);continue;}
    let r=0,g=0,b=0,a=0;
    for(const tap of taps){
      const sx=motion?x+dx*tap.position:cx+(mode?ox*tap.cos-oy*tap.sin:ox*tap.scale);
      const sy=motion?y+dy*tap.position:cy+(mode?ox*tap.sin+oy*tap.cos:oy*tap.scale);
      const at=(clip(Math.round(sy),0,height-1)*width+clip(Math.round(sx),0,width-1))*4;
      const alpha=byte(source,at+3);
      r+=byte(source,at)*alpha;g+=byte(source,at+1)*alpha;b+=byte(source,at+2)*alpha;a+=alpha;
    }
    writeAverage(out,i,r,g,b,a,count,motion&&mode?byte(source,i+3):undefined);
  }
  return out;
}
function lensBlur(source:Bytes,width:number,height:number,step:EffectStep){
  const [radius=12,focus=50,band=20,blades=6,angle=0]=step.values;
  if(blades===1||blades===2)throw Error('絞りは0（円）または3〜12辺を指定してください。');
  if(!radius)return source;
  const center=focus/100*Math.max(1,height-1),sharpBand=band/200*height;
  const falloff=Math.max(1,Math.max(center,height-1-center)-sharpBand);
  const out=new Uint8ClampedArray(source.length),taps=[{x:0,y:0}];
  const rotation=angle*Math.PI/180,sector=blades?Math.PI*2/blades:0;
  for(let k=1;k<=24;k++){
    const direction=k*Math.PI*(3-Math.sqrt(5)),u=Math.sqrt(k/24);
    const aperture=sector?Math.cos(sector/2)/Math.cos(wrap(direction+sector/2,sector)-sector/2):1;
    taps.push({x:u*aperture*Math.cos(direction+rotation),y:u*aperture*Math.sin(direction+rotation)});
  }
  const map=step.resource?.kind==='displacement'?step.resource:null,depth=map?readEffectImageChannels(map):null;
  if(map&&depth){
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const from=(Math.floor(y*map.height/height)*map.width+Math.floor(x*map.width/width))*2;
      const z=depth[from]!/255*100;
      const scale=radius*clip((Math.abs(z-focus)-band/2)/Math.max(1,Math.max(focus,100-focus)-band/2),0,1);
      const at=(y*width+x)*4;
      if(scale<.5){out.set(source.subarray(at,at+4),at);continue;}
      let r=0,g=0,b=0,a=0;
      for(const tap of taps){
        const i=(clip(Math.round(y+tap.y*scale),0,height-1)*width+clip(Math.round(x+tap.x*scale),0,width-1))*4;
        const alpha=byte(source,i+3);
        r+=byte(source,i)*alpha;g+=byte(source,i+1)*alpha;b+=byte(source,i+2)*alpha;a+=alpha;
      }
      writeAverage(out,at,r,g,b,a,taps.length);
    }
    return out;
  }
  for(let y=0;y<height;y++){
    const scale=radius*clip((Math.abs(y-center)-sharpBand)/falloff,0,1);
    const start=y*width*4,end=start+width*4;
    if(scale<.5){out.set(source.subarray(start,end),start);continue;}
    const offsets=taps.map(p=>({dx:Math.round(p.x*scale),row:clip(y+Math.round(p.y*scale),0,height-1)*width}));
    for(let x=0;x<width;x++){
      let r=0,g=0,b=0,a=0;
      for(const tap of offsets){
        const i=(tap.row+clip(x+tap.dx,0,width-1))*4,alpha=byte(source,i+3);
        r+=byte(source,i)*alpha;g+=byte(source,i+1)*alpha;b+=byte(source,i+2)*alpha;a+=alpha;
      }
      writeAverage(out,start+x*4,r,g,b,a,taps.length);
    }
  }
  return out;
}
function detailFilter(source:Bytes,width:number,height:number,step:EffectStep){
  const [a=0,b=0,c=0,d=0]=step.values,high=step.kind==='highPass',sharp=step.kind==='sharpen';
  if(!high&&!a)return source;
  const radius=high?a:b,blurred=blur(source,width,height,radius,radius,true);
  // The last use of a blurred pixel is its own detail calculation. Keep
  // the input immutable and recycle only a private blur result.
  const out=blurred!==source&&blurred instanceof Uint8ClampedArray?blurred:new Uint8ClampedArray(source);
  for(let i=0;i<source.length;i+=4){
    const r=source[i]!,g=source[i+1]!,blue=source[i+2]!,alpha=source[i+3]!;
    const dr=r-blurred[i]!,dg=g-blurred[i+1]!,db=blue-blurred[i+2]!;
    const edge=Math.max(Math.abs(dr),Math.abs(dg),Math.abs(db));
    out[i+3]=alpha;
    if(!alpha||!high&&!sharp&&edge<c){out[i]=r;out[i+1]=g;out[i+2]=blue;continue;}
    const amount=high?1:a/100*(sharp?1-(edge/255)*(c/100):1);
    const gray=d?luminance(dr,dg,db):0;
    out[i]=(high&&!c?b:r)+(d?gray:dr)*amount;
    out[i+1]=(high&&!c?b:g)+(d?gray:dg)*amount;
    out[i+2]=(high&&!c?b:blue)+(d?gray:db)*amount;
  }
  return out;
}
function noiseFilter(source:Bytes,width:number,step:EffectStep){
  const [amount=0,colored=0,normal=0,grain=1,seed=1]=step.values;
  const out=new Uint8ClampedArray(source);
  const random=(x:number,y:number,offset:number)=>{
    let n=Math.imul(x+seed,0x9e3779b1)^Math.imul(y+offset,0x85ebca77);
    n=Math.imul(n^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);
    return ((n^(n>>>16))>>>0)/4294967296;
  };
  for(let i=0;i<out.length;i+=4){
    if(!out[i+3])continue;
    const x=Math.floor((i/4%width)/grain),y=Math.floor(i/4/width/grain);
    for(let c=0;c<3;c++){
      const k=colored?c*11:0,r=random(x,y,k);
      const v=normal?(r+random(x,y,k+3)+random(x,y,k+7)-1.5)/1.5:2*r-1;
      out[i+c]=byte(source,i+c)+v*amount*2.55;
    }
  }
  return out;
}
// A speck is a compact connected component surrounded by one uniform
// background, not a pixel without a like-colored neighbor. Keep this
// conservative on nonuniform artwork; never treat a line segment as dust.
function isolatedMedian(source:Bytes,width:number,height:number,radius:number,threshold:number){
  const out=new Uint8ClampedArray(source),size=width*height;
  if(width<3||height<3)return out;
  const difference=(i:number,j:number)=>{
    const ai=byte(source,i+3)/255,aj=byte(source,j+3)/255;
    return Math.max(Math.abs(ai-aj)*255,Math.abs(byte(source,i)*ai-byte(source,j)*aj),
      Math.abs(byte(source,i+1)*ai-byte(source,j+1)*aj),Math.abs(byte(source,i+2)*ai-byte(source,j+2)*aj));
  };
  // Only a consistent border permits a global background assumption.
  // Exact premultiplied equality includes alpha=0 with hidden RGB.
  const corners=[0,(width-1)*4,(height-1)*width*4,(size-1)*4];
  const background=corners.find(at=>corners.filter(other=>difference(at,other)===0).length>=3);
  if(background===undefined)return out;
  const foreground=new Uint8Array(size),queue=new Uint32Array(size);
  for(let i=0;i<size;i++)if(difference(i*4,background)>0)foreground[i]=1;
  const diameter=2*radius+1;
  for(let start=0;start<size;start++){
    if(foreground[start]!==1)continue;
    let tail=0,left=width,right=0,top=height,bottom=0,touchesEdge=false,contrast=0;
    const enqueue=(at:number)=>{foreground[at]=2;queue[tail++]=at;};
    enqueue(start);
    for(let front=0;front<tail;front++){
      const at=queue[front]!,x=at%width,y=Math.floor(at/width);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      if(x===0||y===0||x===width-1||y===height-1)touchesEdge=true;
      contrast=Math.max(contrast,difference(at*4,background));
      for(let ny=Math.max(0,y-1);ny<=Math.min(height-1,y+1);ny++)
        for(let nx=Math.max(0,x-1);nx<=Math.min(width-1,x+1);nx++){
          const next=ny*width+nx;
          if(foreground[next]===1)enqueue(next);
        }
    }
    const w=right-left+1,h=bottom-top+1;
    if(touchesEdge||contrast<=threshold||Math.max(w,h)>diameter||
      Math.max(w,h)>Math.max(2,2*Math.min(w,h)))continue;
    // Preserve connected linework, including thin diagonals and hollow
    // intentional marks. A dot must occupy a substantial part of its box.
    if(tail<w*h*.5)continue;
    for(let i=0;i<tail;i++){
      const at=queue[i]!*4;
      if(!source[background+3])out.fill(0,at,at+4);
      else out.set(source.subarray(background,background+4),at);
    }
  }
  return out;
}
function medianFilter(source:Bytes,width:number,height:number,step:EffectStep){
  const [radius=1,threshold=18,isolated=1]=step.values;
  if(isolated)return isolatedMedian(source,width,height,radius,threshold);
  // Select the middle rank only. Original kernel position is the stable
  // tie-breaker even at clamped edges and for zero-alpha hidden colours.
  const n=radius*2+1,count=n*n,mid=count>>1;
  const out=new Uint8ClampedArray(source.length),tone=new Float64Array(n*width);
  const index=new Int32Array(count),order=new Int32Array(count),key=new Float64Array(count);
  const compare=(a:number,b:number)=>key[a]!-key[b]!||source[index[a]!+3]!-source[index[b]!+3]!||a-b;
  const rows=new Int32Array(n);
  let next=0;
  for(let y=0;y<height;y++){
    for(;next<=Math.min(y+radius,height-1);next++){
      const start=next%n*width;
      for(let x=0;x<width;x++){
        const at=(next*width+x)*4;
        tone[start+x]=luminance(source[at]!,source[at+1]!,source[at+2]!)*source[at+3]!/255;
      }
    }
    for(let k=0;k<n;k++)rows[k]=clip(y+k-radius,0,height-1);
    for(let x=0;x<width;x++){
      let k=0;
      for(let j=0;j<n;j++){
        const row=rows[j]!,base=row*width,line=row%n*width;
        for(let dx=-radius;dx<=radius;dx++){
          const col=clip(x+dx,0,width-1);
          index[k]=(base+col)*4;key[k]=tone[line+col]!;order[k]=k;k++;
        }
      }
      let left=0,right=count-1;
      while(left<right){
        const pivot=order[(left+right)>>1]!;
        let a=left,b=right;
        while(a<=b){
          while(compare(order[a]!,pivot)<0)a++;
          while(compare(order[b]!,pivot)>0)b--;
          if(a<=b){
            const item=order[a]!;order[a++]=order[b]!;order[b--]=item;
          }
        }
        if(mid<=b)right=b;
        else if(mid>=a)left=a;
        else break;
      }
      const at=index[order[mid]!]!,dest=(y*width+x)*4;
      for(let c=0;c<4;c++)out[dest+c]=source[at+c]!;
    }
  }
  return out;
}
function geometryFilter(source:Bytes,width:number,height:number,step:EffectStep){
  const [a=1,b=1,c=0,ox=0,oy=0,center=0]=step.values;
  const out=new Uint8ClampedArray(source.length);
  if(step.kind==='offset'){
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      let sx=x-(ox?Math.floor(width/2):a),sy=y-(ox?Math.floor(height/2):b);
      if(c===0){sx=wrap(sx,width);sy=wrap(sy,height);}
      if(c===2){sx=clip(sx,0,width-1);sy=clip(sy,0,height-1);}
      if(sx<0||sx>=width||sy<0||sy>=height)continue;
      const at=(sy*width+sx)*4;out.set(source.subarray(at,at+4),(y*width+x)*4);
    }
    return out;
  }
  const bw=a,bh=c?a:b;
  for(let top=-wrap(-oy,bh);top<height;top+=bh)for(let left=-wrap(-ox,bw);left<width;left+=bw){
    const x0=Math.max(0,left),x1=Math.min(width,left+bw),y0=Math.max(0,top),y1=Math.min(height,top+bh);
    let r=0,g=0,b=0,a=0,count=(x1-x0)*(y1-y0);
    if(center){
      const i=(Math.floor((y0+y1-1)/2)*width+Math.floor((x0+x1-1)/2))*4;
      a=byte(source,i+3);r=byte(source,i)*a;g=byte(source,i+1)*a;b=byte(source,i+2)*a;count=1;
    }else{
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
        const i=(y*width+x)*4,w=byte(source,i+3);a+=w;r+=byte(source,i)*w;g+=byte(source,i+1)*w;b+=byte(source,i+2)*w;
      }
    }
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)writeAverage(out,(y*width+x)*4,r,g,b,a,count);
  }
  return out;
}
function hsl(r:number,g:number,b:number){
  const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/510;
  if(!d)return {h:0,s:0,l};
  const angle=max===r?(g-b)/d:max===g?(b-r)/d+2:(r-g)/d+4;
  return {h:wrap(angle*60,360),s:d/(255*(1-Math.abs(2*l-1))),l};
}
function hslChannel(n:number,h:number,l:number,a:number){
  // Preserve the add-and-wrap rounding of wrap(v,12) on the common interval.
  const v=n+h/30,shifted=v+12;
  const k=v>=0&&shifted<24?shifted-12:v>=12&&v<24?v-12:wrap(v,12);
  return 255*(l-a*Math.max(-1,Math.min(k-3,9-k,1)));
}
function emboss(source:Bytes,width:number,height:number,step:EffectStep){
  const [degrees=45,radius=2,depth=100,color=0]=step.values;
  if(!depth)return source;
  const dx=Math.round(radius*Math.cos(degrees*Math.PI/180)),dy=Math.round(radius*Math.sin(degrees*Math.PI/180));
  const out=new Uint8ClampedArray(source);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4;if(!source[i+3])continue;
    const sample=(x:number,y:number)=>{
      const at=(clip(y,0,height-1)*width+clip(x,0,width-1))*4;
      return luminance(byte(source,at),byte(source,at+1),byte(source,at+2))*byte(source,at+3)/255;
    };
    const bump=(sample(x-dx,y-dy)-sample(x+dx,y+dy))*.5*depth/100;
    for(let c=0;c<3;c++)out[i+c]=(color?byte(source,i+c):128)+bump;
  }
  return out;
}
// These operations map each channel independently and preserve alpha.
// Fold strength and blend into the same 256-entry ramps, retaining both
// Uint8Clamped rounding stages. With partial alpha the mathematically
// identical strength can round differently, so share only exact amounts.
function independent(step:EffectStep){
  const [a,b,c]=step.values;
  return step.kind==='levels'||step.kind==='curves'||step.kind==='exposure'||
    step.kind==='brightness'&&!c||step.kind==='invert'&&!a&&!b||step.kind==='temperature'||
    step.kind==='posterize'&&!b&&!c||step.kind==='recolor'&&!b;
}
function toneRamp(source:Bytes,step:EffectStep,locked:boolean){
  const ramp=new Uint8Array(1024);
  for(let i=0;i<256;i++){ramp.fill(i,i*4,i*4+3);ramp[i*4+3]=255;}
  const map=toneFilter(ramp,256,step),out=new Uint8ClampedArray(source);
  const strength=step.strength/100,mode=step.blend;
  const amounts=new Map<number,Uint8ClampedArray>(),alphaMaps:Uint8ClampedArray[]=[];
  if(strength===1&&(!mode||mode==='normal')){
    for(let i=0;i<source.length;i+=4)if(source[i+3]){
      out[i]=map[source[i]!*4]!;out[i+1]=map[source[i+1]!*4+1]!;out[i+2]=map[source[i+2]!*4+2]!;
    }
    return out;
  }
  function table(alpha:number){
    const w=locked?strength:strength*alpha/((1-strength)*alpha+strength*alpha);
    let values=amounts.get(w);
    if(!values){
      values=new Uint8ClampedArray(1024);
      for(let value=0;value<256;value++)for(let c=0;c<3;c++){
        const i=value*4+c,added=map[i]!;
        const color=mode==='multiply'?value*added/255:mode==='screen'?255-(255-value)*(255-added)/255:
          mode==='difference'?Math.abs(value-added):added;
        values[i]=value*(1-w)+color*w;
      }
      amounts.set(w,values);
    }
    return values;
  }
  for(let i=0;i<source.length;i+=4){
    const a=source[i+3]!;
    if(!a)continue;
    const values=alphaMaps[a]??=table(a);
    out[i]=values[source[i]!*4]!;out[i+1]=values[source[i+1]!*4+1]!;out[i+2]=values[source[i+2]!*4+2]!;
  }
  return out;
}
function toneFilter(source:Bytes,width:number,step:EffectStep):Uint8ClampedArray{
  const [a=0,b=0,c=0,d=0,e=0,f=0]=step.values;
  if(step.kind==='levels'&&b<=a)throw Error('入力レベルの白は黒より大きくしてください。');
  const curve=step.kind==='curves'?step.curve??curveFromLegacy(step.values):null;
  if(step.kind==='curves'&&!curve)throw Error('トーンカーブの入力点を順に指定してください。');
  const table=curve?curveTable(curve):null;
  const dark=rgb24(c),light=rgb24(d);
  const out=new Uint8ClampedArray(source),slope=(a:number)=>a<0?1+a/100:1/(1-Math.min(99,a)/100);
  // Avoid allocating input/output arrays and callbacks per pixel.
  if(step.kind==='hue'||step.kind==='vibrance'){
    const hue=step.kind==='hue';
    for(let i=0;i<source.length;i+=4){
      if(!source[i+3])continue;
      const color=hsl(source[i]!,source[i+1]!,source[i+2]!);
      const h=hue?(d?a:color.h+a):color.h;
      const s=hue?(d?b/100:color.s+b/100):color.s+(a/100)*(1-color.s)*Math.min(color.s*4,1)+color.s*b/100;
      const l=hue?clip(color.l+c/100,0,1):color.l;
      const chroma=clip(s,0,1)*Math.min(l,1-l);
      out[i]=hslChannel(0,h,l,chroma);
      out[i+1]=hslChannel(8,h,l,chroma);
      out[i+2]=hslChannel(4,h,l,chroma);
    }
    return out;
  }
  const bayer=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
  const quantize=(v:number,offset:number)=>Math.round(clip(v+offset)/255*(a-1))*255/(a-1);
  for(let i=0;i<source.length;i+=4){
    if(!source[i+3]&&!(step.kind==='invert'&&b))continue;
    const r=byte(source,i),g=byte(source,i+1),bl=byte(source,i+2),y=luminance(r,g,bl);
    let rgb=[r,g,bl];
    switch(step.kind){
      case 'brightness':{
        const change=(v:number)=>(v-127.5)*slope(b)+127.5+a*2.55;
        rgb=rgb.map(v=>c?v+change(y)-y:change(v));break;
      }
      case 'levels':rgb=rgb.map((v,k)=>f&&f!==k+1?v:d+(e-d)*clip((v-a)/(b-a),0,1)**(1/c));break;
      case 'curves':rgb=rgb.map((v,k)=>a&&a!==k+1?v:table![v]!);break;
      case 'exposure':rgb=rgb.map(v=>{
        const u=v/255,linear=u<=.04045?u/12.92:((u+.055)/1.055)**2.4;
        const adjusted=clip(linear*2**a+b,0,1)**(1/c);
        return 255*(adjusted<=.0031308?adjusted*12.92:1.055*adjusted**(1/2.4)-.055);
      });break;
      case 'balance':{
        const l=y/255,weight=a===1?(1-l)**2:a===2?1-(2*l-1)**2:l*l;
        rgb=[r+b*weight*2.55,g+c*weight*2.55,bl+d*weight*2.55];
        if(e){const shift=y-luminance(rgb[0]!,rgb[1]!,rgb[2]!);rgb=rgb.map(v=>v+shift);}
        break;
      }
      case 'temperature':rgb=[r+a*1.35-b*.65,g+b*1.25,bl-a*1.35-b*.65];break;
      case 'grayscale':{
        const {h,s}=hsl(r,g,bl),sector=h/60,k=Math.floor(sector),t=sector-k;
        const weight=step.values[k]!*(1-t)+step.values[(k+1)%6]!*t,gray=clip(y+weight*s*2.55);
        const tint=rgb24(step.values[7]!);
        rgb=tint.map(v=>step.values[6]?gray+(v-128)*Math.min(gray,255-gray)/128:gray);
        break;
      }
      case 'mixer':{
        const original=rgb,monochrome=step.values[12];
        rgb=original.map((_,k)=>{
          const offset=monochrome?0:k*4;
          return (step.values[offset]!*r+step.values[offset+1]!*g+step.values[offset+2]!*bl)/100+step.values[offset+3]!*2.55;
        });break;
      }
      case 'selective':{
        const {h,s,l}=hsl(r,g,bl);
        const hz=(a-1)*60,dist=Math.abs(wrap(h-hz+180,360)-180);
        const weight=a<=6?s*Math.max(0,1-dist/85):a===7?(1-s)*(1-Math.abs(2*l-1)):
          a===8?(1-s)*l*l:(1-s)*(1-l)**2;
        rgb=rgb.map((v,k)=>{
          const delta=-(step.values[k+1]!+e)/100;
          return v+delta*(f?255:delta<0?v:255-v)*weight;
        });break;
      }
      case 'recolor':rgb=rgb24(a);if(b)out[i+3]=byte(source,i+3)*clip((c-y)/Math.max(1,c),0,1);break;
      case 'invert':rgb=rgb.map(v=>a?v+255-2*y:255-v);if(b)out[i+3]=255-byte(source,i+3);break;
      case 'posterize':{
        const offset=c?((bayer[(Math.floor(i/4/width)%4)*4+(i/4%width)%4]??0)+.5-8)/16*255/(a-1):0;
        rgb=rgb.map(v=>b?v+quantize(y,offset)-y:quantize(v,offset));break;
      }
      case 'threshold':rgb=(b?rgb[b-1]!:y)>=a?light:dark;break;
    }
    for(let channel=0;channel<3;channel++)out[i+channel]=rgb[channel]!;
  }
  return out;
}

function alphaExtrema(source:Bytes,width:number,height:number,radius:number,inside:boolean){
  const original=new Uint8Array(width*height);
  for(let i=0;i<original.length;i++)original[i]=source[i*4+3]!;
  function axis(input:Uint8Array,vertical:boolean){
    const out=new Uint8Array(input.length),length=vertical?height:width,lines=vertical?width:height;
    const advance=vertical?1:width,stride=vertical?width:1,queue=new Int32Array(length+2*radius);
    for(let line=0;line<lines;line++){
      const start=line*advance;
      const sample=(i:number)=>i<0||i>=length?0:input[start+i*stride]!;
      let head=0,tail=0;
      for(let i=-radius;i<length+radius;i++){
        while(head<tail&&queue[head]!<i-2*radius)head++;
        while(head<tail&&(inside?sample(queue[tail-1]!)>=sample(i):sample(queue[tail-1]!)<=sample(i)))tail--;
        queue[tail++]=i;
        if(i>=radius)out[start+(i-radius)*stride]=sample(queue[head]!);
      }
    }
    return out;
  }
  return axis(axis(original,false),true);
}
// Shadow and glow only sample the alpha plane. Keep the horizontal
// 8-bit rounding and edge clamping, then advance vertical sums by row.
function boxAlpha(source:Bytes,width:number,height:number,r:number){
  const n=r*2+1,ring=new Uint8ClampedArray(Math.min(height,n)*width);
  const sums=new Int32Array(width),out=new Uint8ClampedArray(width*height);
  let next=0;
  for(let y=0;y<height;y++){
    for(;next<=Math.min(height-1,y+r);next++){
      const base=next*width*4+3,at=next%n*width;
      let sum=0;
      for(let x=-r;x<=r;x++)sum+=source[base+clip(x,0,width-1)*4]!;
      for(let x=0;x<width;x++){
        ring[at+x]=sum/n;
        sum+=source[base+Math.min(width-1,x+r+1)*4]!-source[base+Math.max(0,x-r)*4]!;
      }
    }
    if(!y)for(let k=-r;k<r;k++){
      const base=clip(k,0,height-1)*width;
      for(let x=0;x<width;x++)sums[x]=sums[x]!+ring[base+x]!;
    }
    const add=Math.min(height-1,y+r)%n*width,remove=Math.max(0,y-r)%n*width;
    for(let x=0;x<width;x++){
      const value=sums[x]!+ring[add+x]!;
      out[y*width+x]=value/n;
      sums[x]=value-ring[remove+x]!;
    }
  }
  return out;
}
function alphaStyle(source:Bytes,width:number,height:number,step:EffectStep){
  const shadow=step.kind==='shadow',outline=step.kind==='outline';
  const [a=0,b=0,c=0,d=0,e=0,f=0]=step.values;
  const radius=shadow?c:a,color=rgb24(shadow?d:b),inner=shadow?e:c,opacity=(shadow?f:d)/100;
  if(!opacity)return source;
  const outlineAlpha=outline?alphaExtrema(source,width,height,radius,!!inner):null;
  const smooth=outline?null:boxAlpha(source,width,height,radius);
  const out=new Uint8ClampedArray(source);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4,original=byte(source,i+3)/255;
    const sx=x-(shadow?a:0),sy=y-(shadow?b:0);
    const coverage=outlineAlpha?(outlineAlpha[i/4]??0)/255:sx<0||sy<0||sx>=width||sy>=height?0:byte(smooth!,sy*width+sx)/255;
    if(inner){
      if(!original)continue;
      const mix=(1-coverage)*opacity;
      for(let c=0;c<3;c++)out[i+c]=byte(source,i+c)*(1-mix)+color[c]!*mix;
    }else{
      const lower=coverage*opacity*(1-original),alpha=original+lower;
      if(!lower||!alpha)continue;
      for(let c=0;c<3;c++)out[i+c]=(byte(source,i+c)*original+color[c]!*lower)/alpha;
      out[i+3]=alpha*255;
    }
  }
  return out;
}
function patternFilter(source:Bytes,width:number,height:number,step:EffectStep){
  const [a=0,b=0,c=0,d=0,e=0,f=0]=step.values,out=new Uint8ClampedArray(source);
  const mode=step.kind==='overlay',angle=(mode?d:b)*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
  const first=rgb24(mode?b:c),second=rgb24(c);
  const length=Math.abs(width*cos)+Math.abs(height*sin),strength=f/100;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4;if(!source[i+3])continue;
    const sx=(x-width/2)*cos+(y-height/2)*sin;
    if(mode){
      const t=a===0?0:a===1?clip(sx/Math.max(length,1)+.5,0,1):Math.floor(wrap(sx,2*e)/e);
      for(let channel=0;channel<3;channel++)
        out[i+channel]=byte(source,i+channel)*(1-strength)+(first[channel]!*(1-t)+second[channel]!*t)*strength;
    }else{
      const sy=-(x-width/2)*sin+(y-height/2)*cos;
      const dx=wrap(sx,a)-a/2,dy=wrap(sy,a)-a/2;
      const ink=1-luminance(byte(source,i),byte(source,i+1),byte(source,i+2))/255;
      const radius=Math.sqrt(ink/Math.PI)*a;
      const covered=clip(.5+radius-Math.hypot(dx,dy),0,1);
      for(let channel=0;channel<3;channel++)out[i+channel]=d?first[channel]!:255+(first[channel]!-255)*covered;
      if(d)out[i+3]=byte(source,i+3)*covered;
    }
  }
  return out;
}
function edgeFilter(source:Bytes,width:number,height:number,step:EffectStep){
  const [threshold=30,strength=100,ink=0,transparent=1]=step.values,color=rgb24(ink);
  const out=new Uint8ClampedArray(source.length);
  const sample=(x:number,y:number)=>{
    const i=(clip(y,0,height-1)*width+clip(x,0,width-1))*4,alpha=byte(source,i+3)/255;
    return 255*(1-alpha)+alpha*luminance(byte(source,i),byte(source,i+1),byte(source,i+2));
  };
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const gx=sample(x+1,y-1)+2*sample(x+1,y)+sample(x+1,y+1)-sample(x-1,y-1)-2*sample(x-1,y)-sample(x-1,y+1);
    const gy=sample(x-1,y+1)+2*sample(x,y+1)+sample(x+1,y+1)-sample(x-1,y-1)-2*sample(x,y-1)-sample(x+1,y-1);
    const amount=clip((Math.hypot(gx,gy)/4-threshold)/(255-threshold)*strength/100,0,1),i=(y*width+x)*4;
    for(let c=0;c<3;c++)out[i+c]=transparent?color[c]!:255+(color[c]!-255)*amount;
    out[i+3]=transparent?amount*255:255;
  }
  return out;
}

// A local step can be evaluated in a selected rectangle with its input
// halo. Coordinate-dependent filters must keep their original coordinate
// system. Unbounded support is conservative and always runs on the full frame.
const domains={
  gaussian:'local',box:'local',motion:'local',lens:'coordinate',radial:'coordinate',
  sharpen:'local',unsharp:'local',highPass:'local',noise:'coordinate',median:'local',
  brightness:'point',levels:'point',curves:'point',exposure:'point',hue:'point',
  vibrance:'point',balance:'point',temperature:'point',grayscale:'point',mixer:'point',
  selective:'point',invert:'point',posterize:'coordinate',threshold:'point',lut:'point',
  mosaic:'coordinate',offset:'coordinate',displace:'coordinate',halftone:'coordinate',
  edges:'local',recolor:'point',outline:'local',shadow:'local',glow:'local',
  overlay:'coordinate',emboss:'local',bloom:'global',fringe:'coordinate',rays:'global',bokeh:'global',
  vignette:'coordinate',glitch:'coordinate',rimLight:'local',aerial:'coordinate',thicken:'local',thin:'local'
} as const satisfies Record<RasterEffect,'point'|'local'|'coordinate'|'global'>;

export function effectSupport(step:EffectStep){
  const [a=0,b=0,c=0]=step.values;
  if(domains[step.kind]==='point')return 0;
  switch(step.kind){
    case 'box':return c?a:Math.max(a,b);
    case 'gaussian':case 'highPass':case 'outline':case 'glow':return a;
    case 'shadow':return Math.max(Math.abs(a),Math.abs(b))+c;
    case 'median':return c?Infinity:a;
    case 'edges':return 1;case 'thin':case 'thicken':return a;case 'rimLight':return c;
    case 'emboss':return b;
    case 'sharpen':case 'unsharp':return b;
    default:return Infinity;
  }
}
function selectedEffect(source:Bytes,width:number,height:number,steps:EffectStep[],mask:Uint8Array,locked:boolean){
  let radius=0,halo=0;
  for(const step of steps){
    if(!step.enabled||!step.strength)continue;
    if(step.mask)return;
    const support=effectSupport(step);
    radius=Math.max(radius,support);halo+=support;
  }
  if(!Number.isFinite(radius))return;
  // The same selection is applied after every stage. Outside it, input
  // remains identical at every stage, so one maximum halo is sufficient.
  let x0=width,x1=0,y0=height,y1=0;
  for(let y=0;y<height;y++){
    let x=0,end=width;
    while(x<width&&!mask[y*width+x])x++;
    if(x===width)continue;
    while(!mask[y*width+end-1])end--;
    x0=Math.min(x0,x);x1=Math.max(x1,end);y0=Math.min(y0,y);y1=y+1;
  }
  if(x0===width)return;
  x0=Math.max(0,x0-radius);y0=Math.max(0,y0-radius);
  const w=Math.min(width,x1+radius)-x0,h=Math.min(height,y1+radius)-y0;
  if(w*h<=width*height/2){
    const out=new Uint8ClampedArray(source);
    render(out,x0,y0,w,h,0);
    return out;
  }
  // Sparse selections can span the whole canvas. Read the accumulated
  // halo from the original for each occupied tile, write only its centre.
  // If overlap would exceed a full pass, use the regular full-frame path.
  const size=128,tiles:number[]=[];
  let cost=0;
  for(let y=0;y<height;y+=size)for(let x=0;x<width;x+=size){
    const right=Math.min(width,x+size),bottom=Math.min(height,y+size);
    let occupied=false;
    for(let j=y;j<bottom&&!occupied;j++){
      for(let i=j*width+x,end=j*width+right;i<end;i++)if(mask[i]){occupied=true;break;}
    }
    if(!occupied)continue;
    cost+=(right-x+2*halo)*(bottom-y+2*halo);
    if(cost>width*height/2)return;
    tiles.push(x,y);
  }
  const out=new Uint8ClampedArray(source);
  for(let i=0;i<tiles.length;i+=2){
    const x=tiles[i]!,y=tiles[i+1]!;
    render(out,x,y,Math.min(size,width-x),Math.min(size,height-y),halo);
  }
  return out;

  function render(out:Uint8ClampedArray,x:number,y:number,w:number,h:number,padding:number){
    const left=Math.max(0,x-padding),top=Math.max(0,y-padding);
    const pw=Math.min(width,x+w+padding)-left,ph=Math.min(height,y+h+padding)-top;
    const input=new Uint8Array(pw*ph*4),alpha=new Uint8Array(pw*ph);
    for(let row=0;row<ph;row++){
      const at=(row+top)*width+left;
      input.set(source.subarray(at*4,(at+pw)*4),row*pw*4);
      alpha.set(mask.subarray(at,at+pw),row*pw);
    }
    const patch=executeSteps(input,pw,ph,steps,alpha,locked);
    for(let row=0;row<h;row++){
      const at=((row+y-top)*pw+x-left)*4;
      out.set(patch.subarray(at,at+w*4),((row+y)*width+x)*4);
    }
  }
}

export function applyRasterEffects(source:Bytes,width:number,height:number,recipe:readonly EffectStep[],mask:Uint8Array|null,alphaLocked=false){
  const steps=readEffectSteps(recipe);
  if(!steps||source.length!==width*height*4||mask&&mask.length!==width*height)throw Error('効果の設定を確認してください。');
  if(mask&&width*height>=65536){
    const partial=selectedEffect(source,width,height,steps,mask,alphaLocked);
    if(partial)return partial;
  }
  return executeSteps(source,width,height,steps,mask,alphaLocked);
}
function executeSteps(source:Bytes,width:number,height:number,steps:EffectStep[],mask:Uint8Array|null,alphaLocked:boolean){
  let result:Bytes=source;
  // Keep pixels outside the selection unchanged for neighbourhood filters.
  // Blend the common feather once after the stack, including partially covered pixels.
  const combined=!!mask&&steps.filter(step=>step.enabled&&step.strength>0).length>1;
  for(const step of steps){
    if(!step.enabled||!step.strength)continue;
    const [a=0,b=0,c=0,d=0]=step.values;
    if(result.length>=4096&&!mask&&!step.mask&&independent(step)){
      result=toneRamp(result,step,alphaLocked);
      continue;
    }
    let filtered:Bytes;
    switch(step.kind){
      case 'gaussian':filtered=blur(result,width,height,a,a,true);if(b)filtered=keepAlpha(filtered,result);break;
      case 'box':filtered=blur(result,width,height,a,c?a:b,false);if(d)filtered=keepAlpha(filtered,result);break;
      case 'motion':case 'radial':filtered=sampledBlur(result,width,height,step);break;
      case 'lens':filtered=lensBlur(result,width,height,step);break;
      case 'sharpen':case 'unsharp':case 'highPass':filtered=detailFilter(result,width,height,step);break;
      case 'noise':filtered=noiseFilter(result,width,step);break;
      case 'median':filtered=medianFilter(result,width,height,step);break;
      case 'halftone':case 'overlay':filtered=patternFilter(result,width,height,step);break;
      case 'outline':case 'glow':case 'shadow':filtered=alphaStyle(result,width,height,step);break;
      case 'edges':filtered=edgeFilter(result,width,height,step);break;
      case 'bloom':case 'fringe':case 'rays':case 'bokeh':case 'vignette':case 'glitch':
      case 'rimLight':case 'aerial':case 'thicken':case 'thin':filtered=finish(result,width,height,step);break;
      case 'emboss':filtered=emboss(result,width,height,step);break;
      case 'lut':filtered=step.resource?.kind==='colorTable'?applyColorTable(result,step.resource):result;break;
      case 'displace':filtered=step.resource?.kind==='displacement'?applyDisplacement(result,width,height,step.resource,a,b,c,!!d):result;break;
      case 'mosaic':case 'offset':filtered=geometryFilter(result,width,height,step);break;
      default:filtered=result.length>=4096&&independent(step)
        ?toneRamp(result,{...step,strength:100,blend:'normal'},false):toneFilter(result,width,step);
    }
    if(filtered===result)continue;
    if(step.strength===100&&!mask&&!step.mask&&!alphaLocked&&(!step.blend||step.blend==='normal')){result=filtered;continue;}
    const blended=filtered instanceof Uint8ClampedArray?filtered:new Uint8ClampedArray(result.length);
    mixFiltered(result,filtered,blended,width,step,mask,alphaLocked,combined);
    result=blended;
  }
  if(combined&&mask&&result!==source){
    for(let p=0;p<mask.length;p++){
      const coverage=mask[p]!/255;
      if(!coverage||coverage===1)continue;
      const i=p*4,base=source[i+3]!*(1-coverage),added=result[i+3]!*coverage,total=base+added;
      if(total)for(let c=0;c<3;c++)result[i+c]=(source[i+c]!*base+result[i+c]!*added)/total;
      result[i+3]=total;
    }
  }
  return result!==source&&result instanceof Uint8ClampedArray?result:new Uint8ClampedArray(result);
}

// Ordinary execution can overwrite the filtered plane. A strength-only
// preview instead keeps it intact for the next blend with the same source.
export function mixFiltered(result:Bytes,filtered:Bytes,blended:Uint8ClampedArray,width:number,step:EffectStep,
  mask:Uint8Array|null,alphaLocked:boolean,combined:boolean){
  const strength=step.strength/100;
  if(!mask&&!step.mask&&(!step.blend||step.blend==='normal')&&strength>0){
    const inverse=1-strength;
    // Retain both alpha products even at equal alpha: cancelling them
    // changes half-byte ties in the straight colour channels.
    for(let i=0;i<blended.length;i+=4){
      const oldA=result[i+3]!,newA=filtered[i+3]!,alpha=oldA*inverse+newA*strength;
      const w=alphaLocked?(oldA?strength:0):alpha>0?strength*newA/alpha:0,keep=1-w;
      blended[i]=result[i]!*keep+filtered[i]!*w;
      blended[i+1]=result[i+1]!*keep+filtered[i+1]!*w;
      blended[i+2]=result[i+2]!*keep+filtered[i+2]!*w;
      blended[i+3]=alphaLocked?oldA:alpha;
    }
    return;
  }
  for(let i=0;i<blended.length;i+=4){
    const p=i/4,clipMask=step.mask?.enabled?samplePixelMask(step.mask,p%width+.5,Math.floor(p/width)+.5)/255:1;
    const coverage=mask?byte(mask,p)/255:1;
    const w=strength*(combined?(coverage?Math.min(clipMask/coverage,1):0):Math.min(clipMask,coverage)),oldA=byte(result,i+3),newA=byte(filtered,i+3);
    if(w===0||alphaLocked&&oldA===0){for(let c=0;c<4;c++)blended[i+c]=result[i+c]!;continue;}
    const amount=alphaLocked?w:((1-w)*oldA+w*newA)>0?w*newA/((1-w)*oldA+w*newA):0;
    for(let k=0;k<3;k++){
      const old=byte(result,i+k),added=byte(filtered,i+k);
      const color=!oldA?added:step.blend==='multiply'?old*added/255:step.blend==='screen'?255-(255-old)*(255-added)/255:
        step.blend==='difference'?Math.abs(old-added):added;
      blended[i+k]=old*(1-amount)+color*amount;
    }
    blended[i+3]=alphaLocked?oldA:oldA*(1-w)+newA*w;
  }
}
