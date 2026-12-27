/** C06 per-pixel selection density, independent of raster layer content. */
export type CombineMode='replace'|'add'|'subtract'|'intersect'|'xor';
export type SelectionShape=
 | Readonly<{type:'rectangle'|'ellipse';x:number;y:number;width:number;height:number}>
 | Readonly<{type:'polygon'|'lasso';points:readonly Readonly<{x:number;y:number}>[]}>;
export type MaskData=Readonly<{width:number;height:number;alpha:Uint8Array}>;

const limit=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
type Vertex=Readonly<{x:number;y:number}>;

function polygonMask(points:readonly Vertex[],width:number,height:number,output:Uint8Array){
  if(points.length<3)return;
  // Bin edges by their first covered half-row. The lower endpoint belongs
  // to the edge, the upper one does not. Retain the original orientation
  // when evaluating each intersection so ties at .25/.75 remain exact.
  const starts=new Map<number,number[]>();
  let top=height*2,bottom=0;
  for(let i=0;i<points.length;i++){
    const a=points[i]!,b=points[i?i-1:points.length-1]!;
    if(!Number.isFinite(a.x)||!Number.isFinite(a.y))return;
    const first=Math.max(0,Math.ceil(Math.min(a.y,b.y)*2-.5));
    const end=Math.min(height*2,Math.ceil(Math.max(a.y,b.y)*2-.5));
    if(first>=end)continue;
    const bucket=starts.get(first);
    if(bucket)bucket.push(i);else starts.set(first,[i]);
    top=Math.min(top,first);bottom=Math.max(bottom,end);
  }
  const active:number[]=[],hits:number[]=[],events:number[]=[];
  for(let y=Math.floor(top/2);y*2<bottom;y++){
    events.length=0;
    for(let row=2*y;row<2*y+2;row++){
      const sy=row*.5+.25,added=starts.get(row);
      if(added)for(const index of added)active.push(index);
      hits.length=0;
      let live=0;
      for(const index of active){
        const a=points[index]!,b=points[index?index-1:points.length-1]!;
        if(a.y<=sy&&b.y<=sy)continue;
        active[live++]=index;
        hits.push((b.x-a.x)*(sy-a.y)/(b.y-a.y)+a.x);
      }
      active.length=live;
      hits.sort((a,b)=>a-b);
      for(let i=0;i+1<hits.length;i+=2)for(const ox of [.25,.75]){
        const left=Math.max(0,Math.ceil(hits[i]!-ox)),right=Math.min(width,Math.ceil(hits[i+1]!-ox));
        // Even events start a covered interval and odd events end it.
        if(left<right)events.push(left*2,right*2+1);
      }
    }
    events.sort((a,b)=>a-b);
    let count=0,start=0;
    for(const event of events){
      const x=event>>1;
      if(count&&x>start)output.fill(count*255/4,y*width+start,y*width+x);
      start=x;count+=(event&1)?-1:1;
    }
  }
}

export function rasterizeSelection(shape:SelectionShape,width:number,height:number):MaskData{
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>64_000_000)
    throw Error('選択範囲の作品の大きさが正しくありません。');
  const output=new Uint8Array(width*height);
  if('points' in shape){
    polygonMask(shape.points,width,height,output);
    return {width,height,alpha:output};
  }
  const bounds=shape;
  const x0=limit(Math.floor(bounds.x)-1,0,width),y0=limit(Math.floor(bounds.y)-1,0,height);
  const x1=limit(Math.ceil(bounds.x+bounds.width)+1,0,width);
  const y1=limit(Math.ceil(bounds.y+bounds.height)+1,0,height);
  if(!Number.isFinite(x0+y0+x1+y1)||x0>=x1||y0>=y1)return {width,height,alpha:output};
  if(shape.type==='rectangle'){
    // The four coverage samples factor into two independent axes. All
    // fully covered rows are identical, including their fractional edges.
    const right=shape.x+shape.width,bottom=shape.y+shape.height;
    let row=-1;
    for(let y=y0;y<y1;y++){
      const count=Number(y+.25>=shape.y&&y+.25<bottom)+Number(y+.75>=shape.y&&y+.75<bottom);
      if(!count)continue;
      const at=y*width;
      if(count===2&&row>=0){output.copyWithin(at+x0,row+x0,row+x1);continue;}
      if(count===2)row=at;
      for(let x=x0;x<x1;x++){
        const hits=Number(x+.25>=shape.x&&x+.25<right)+Number(x+.75>=shape.x&&x+.75<right);
        output[at+x]=count*hits*255/4;
      }
    }
    return {width,height,alpha:output};
  }
  const rx=shape.width/2,ry=shape.height/2;
  if(rx<=0||ry<=0)return {width,height,alpha:output};
  // Each of the four samples covers one interval. Use the same inequality
  // as the original pixel test at both ends (including exact tangencies).
  // The interior never needs individual square roots or a count buffer.
  const events:number[]=[];
  for(let y=y0;y<y1;y++){
    events.length=0;
    for(const oy of [.25,.75]){
      const v=((y+oy-shape.y-ry)/ry)**2;
      if(v>1)continue;
      const span=rx*Math.sqrt(1-v),cx=shape.x+rx;
      for(const ox of [.25,.75]){
        let left=Math.max(x0,Math.floor(cx-span)-1),right=Math.min(x1,Math.ceil(cx+span)+1);
        while(left<right&&((left+ox-shape.x-rx)/rx)**2+v>1)left++;
        while(left<right&&((right-1+ox-shape.x-rx)/rx)**2+v>1)right--;
        if(left<right)events.push(left*2,right*2+1);
      }
    }
    events.sort((a,b)=>a-b);
    let count=0,start=0;
    for(const event of events){
      const x=event>>1;
      if(count&&x>start)output.fill(count*255/4,y*width+start,y*width+x);
      start=x;count+=(event&1)?-1:1;
    }
  }
  return {width,height,alpha:output};
}
export function combineSelection(previous:MaskData|null,next:MaskData,mode:CombineMode):MaskData{
  if(mode==='replace')return next;
  // Subtraction/intersection against an empty selection must remain empty.
  if(!previous)return mode==='add'||mode==='xor'?next:{width:next.width,height:next.height,alpha:new Uint8Array(next.alpha.length)};
  if(previous.width!==next.width||previous.height!==next.height)throw Error('範囲の大きさが異なります。');
  // Outside the new shape only intersection changes the old selection.
  // Copy the surviving samples in bulk and visit the overlap in row order.
  const {width,height}=next;
  const bounds=next.alpha.length>65536?boundsOfSelection(next):{x:0,y:0,width,height};
  const data=mode==='intersect'?new Uint8Array(next.alpha.length):previous.alpha.slice();
  if(bounds)for(let y=bounds.y;y<bounds.y+bounds.height;y++){
    const start=y*width+bounds.x;
    for(let i=start;i<start+bounds.width;i++){
      const a=previous.alpha[i]!,b=next.alpha[i]!;
      data[i]=mode==='add'?Math.max(a,b):
        mode==='subtract'?Math.max(0,a-b):
        mode==='xor'?Math.abs(a-b):
        Math.round(a*b/255);
    }
  }
  return {width:next.width,height:next.height,alpha:data};
}
export function invertSelection(mask:MaskData):MaskData{
  const alpha=new Uint8Array(mask.alpha.length);
  let i=0;
  if(!(mask.alpha.byteOffset&3)){
    const input=new Uint32Array(mask.alpha.buffer,mask.alpha.byteOffset,alpha.length>>>2);
    const output=new Uint32Array(alpha.buffer,0,input.length);
    for(let j=0;j<input.length;j++)output[j]=~input[j]!;
    i=input.length*4;
  }
  for(;i<alpha.length;i++)alpha[i]=255-mask.alpha[i]!;
  return {width:mask.width,height:mask.height,alpha};
}
export function fullSelection(width:number,height:number):MaskData{
  return {width,height,alpha:new Uint8Array(width*height).fill(255)};
}
export function boundsOfSelection(mask:MaskData):Readonly<{x:number;y:number;width:number;height:number}>|null{
  const {width,height,alpha}=mask;
  let left=width,top=height,right=-1,bottom=-1;
  const words=alpha.byteOffset%4===0?new Uint32Array(alpha.buffer,alpha.byteOffset,alpha.length>>>2):null;
  // Only scan inward to the first nonzero sample on each side. An
  // existing horizontal extent never needs to be measured again.
  for(let y=0;y<height;y++){
    const row=y*width;
    let x=0;
    if(words){
      while(x<width&&((row+x)&3)&&!alpha[row+x])x++;
      if(!((row+x)&3))while(x+4<=width&&!words[(row+x)>>>2])x+=4;
    }
    while(x<width&&!alpha[row+x])x++;
    if(x===width)continue;
    top=Math.min(top,y);bottom=y;left=Math.min(left,x);
    let last=width-1;
    while(last>right&&!alpha[row+last])last--;
    right=last;
  }
  return bottom<0?null:{x:left,y:top,width:right-left+1,height:bottom-top+1};
}
export function translateSelection(mask:MaskData,dx:number,dy:number):MaskData{
  const offsetX=Math.round(dx),offsetY=Math.round(dy);
  const result=new Uint8Array(mask.alpha.length);
  for(let y=0;y<mask.height;y++){
    const sy=y-offsetY;
    if(sy<0||sy>=mask.height)continue;
    const fromX=Math.max(0,-offsetX),endX=Math.min(mask.width,mask.width-offsetX);
    if(fromX>=endX)continue;
    result.set(mask.alpha.subarray(sy*mask.width+fromX,sy*mask.width+endX),
      y*mask.width+fromX+offsetX);
  }
  return {width:mask.width,height:mask.height,alpha:result};
}
/** Copy only the selected rectangle's alpha for a small clipboard job.
 * Never transfer or scan the full 4K mask in a small selection copy. */
export function cropSelectionMask(mask:MaskData,area:Readonly<{x:number;y:number;width:number;height:number}>):MaskData{
  const {x,y,width,height}=area;
  if(![x,y,width,height,mask.width,mask.height].every(Number.isSafeInteger)||
    width<1||height<1||x<0||y<0||x+width>mask.width||y+height>mask.height||
    mask.alpha.length!==mask.width*mask.height)
    throw Error('切り出す選択範囲が正しくありません。');
  const alpha=new Uint8Array(width*height);
  for(let row=0;row<height;row++)
    alpha.set(mask.alpha.subarray((y+row)*mask.width+x,(y+row)*mask.width+x+width),row*width);
  return {width,height,alpha};
}
export function maskImage(pixels:Uint8Array|Uint8ClampedArray,mask:MaskData):Uint8ClampedArray{
  if(pixels.length!==mask.alpha.length*4)throw Error('選択の大きさが作品に一致しません。');
  const result=new Uint8ClampedArray(pixels);
  for(let i=0;i<mask.alpha.length;i++){
    const a=mask.alpha[i]!,offset=i*4+3;
    result[offset]=Math.round(result[offset]!*a/255);
    if(result[offset]===0){result[i*4]=0;result[i*4+1]=0;result[i*4+2]=0;}
  }
  return result;
}
export function eraseMaskedPixels(pixels:Uint8Array|Uint8ClampedArray,mask:MaskData):Uint8ClampedArray{
  if(pixels.length!==mask.alpha.length*4)throw Error('選択の大きさが作品に一致しません。');
  const result=new Uint8ClampedArray(pixels);
  for(let i=0;i<mask.alpha.length;i++){
    const alpha=mask.alpha[i]!,offset=i*4+3;
    result[offset]=Math.round(result[offset]!*(255-alpha)/255);
    if(!result[offset]){result[i*4]=0;result[i*4+1]=0;result[i*4+2]=0;}
  }
  return result;
}
export function featherMask(mask:MaskData,radius:number):MaskData{
  if(!Number.isInteger(radius)||radius<0||radius>32)throw Error('ぼかし幅は0〜32pxで指定してください。');
  if(!radius)return mask;
  const w=mask.width,h=mask.height,column=new Uint8Array(h),out=new Uint8Array(mask.alpha.length);
  const span=2*radius+1;
  for(let y=0;y<h;y++){
    let sum=0;for(let x=-radius;x<=radius;x++)sum+=mask.alpha[y*w+limit(x,0,w-1)]!;
    for(let x=0;x<w;x++){
      out[y*w+x]=Math.round(sum/span);
      sum-=mask.alpha[y*w+limit(x-radius,0,w-1)]!;
      sum+=mask.alpha[y*w+limit(x+radius+1,0,w-1)]!;
    }
  }
  for(let x=0;x<w;x++){
    for(let y=0;y<h;y++)column[y]=out[y*w+x]!;
    let sum=0;for(let y=-radius;y<=radius;y++)sum+=column[limit(y,0,h-1)]!;
    for(let y=0;y<h;y++){
      out[y*w+x]=Math.round(sum/span);
      sum-=column[limit(y-radius,0,h-1)]!;
      sum+=column[limit(y+radius+1,0,h-1)]!;
    }
  }
  return {width:w,height:h,alpha:out};
}

/** Separable monotone sliding-window maximum/minimum; O(width*height). */
export function growOrShrink(mask:MaskData,radius:number,mode:'grow'|'shrink'):MaskData{
  if(!Number.isInteger(radius)||radius<0||radius>128)throw Error('拡張・縮小幅は0〜128pxで指定してください。');
  if(!radius)return mask;
  const w=mask.width,h=mask.height;
  const column=new Uint8Array(h),result=new Uint8Array(mask.alpha.length);
  const max=mode==='grow',windowLength=2*radius+1;
  const deque=new Int32Array(Math.max(w,h)+windowLength);
  const slide=(length:number,read:(index:number)=>number,write:(index:number,value:number)=>void)=>{
    let head=0,tail=0;
    for(let i=-radius;i<length+radius;i++){
      const value=read(limit(i,0,length-1));
      while(tail>head&&(max?read(limit(deque[tail-1]!,0,length-1))<=value:
        read(limit(deque[tail-1]!,0,length-1))>=value))tail--;
      deque[tail++]=i;
      while(tail>head&&deque[head]!<=i-windowLength)head++;
      if(i>=radius){
        const x=i-radius;
        if(x<length)write(x,read(limit(deque[head]!,0,length-1)));
      }
    }
  };
  for(let y=0;y<h;y++)slide(w,x=>mask.alpha[y*w+x]!, (x,value)=>{result[y*w+x]=value;});
  for(let x=0;x<w;x++){
    for(let y=0;y<h;y++)column[y]=result[y*w+x]!;
    slide(h,y=>column[y]!, (y,value)=>{result[y*w+x]=value;});
  }
  return {width:w,height:h,alpha:result};
}
export function selectionBorder(mask:MaskData,radius:number):MaskData{
  const outer=growOrShrink(mask,radius,'grow'),
    inner=growOrShrink(mask,radius,'shrink'),out=new Uint8Array(mask.alpha.length);
  for(let i=0;i<out.length;i++)out[i]=Math.max(0,outer.alpha[i]!-inner.alpha[i]!);
  return {width:mask.width,height:mask.height,alpha:out};
}

/** A selection brush deposits partial alpha and records one mask change per stroke. */
export type SelectionBrushPoint=Readonly<{x:number;y:number;pressure:number}>;
export type SelectionBrushSettings=Readonly<{
  size:number;opacity:number;hardness:number;mode:'add'|'subtract';
}>;
export function brushSelection(
  mask:MaskData,points:readonly SelectionBrushPoint[],settings:SelectionBrushSettings
):MaskData{
  const result={...mask,alpha:mask.alpha.slice()};
  paintSelectionBrush(result,points,settings);
  return result;
}
/** Mutates an owned scratch mask. Preview workers append only new segments;
 * the committed brush uses the same kernel with a fresh mask and from=0. */
export function paintSelectionBrush(
  mask:MaskData,points:readonly SelectionBrushPoint[],settings:SelectionBrushSettings,from=0
):void{
  const {width,height}=mask;
  if(mask.alpha.length!==width*height||
    !Number.isInteger(from)||from<0||from>points.length||
    !Number.isFinite(settings.size)||settings.size<1||settings.size>800||
    !Number.isFinite(settings.opacity)||settings.opacity<0||settings.opacity>1||
    !Number.isFinite(settings.hardness)||settings.hardness<0||settings.hardness>1)
    throw Error('選択ブラシの設定か入力が正しくありません。');
  const out=mask.alpha;
  const paint=(x:number,y:number,pressure:number)=>{
    const radius=Math.max(.5,settings.size*(.25+.75*limit(pressure,0,1))*.5);
    const inner=radius*settings.hardness;
    const x0=Math.max(0,Math.floor(x-radius)),x1=Math.min(width,Math.ceil(x+radius));
    const y0=Math.max(0,Math.floor(y-radius)),y1=Math.min(height,Math.ceil(y+radius));
    for(let py=y0;py<y1;py++)for(let px=x0;px<x1;px++){
      const dist=Math.hypot(px+.5-x,py+.5-y);
      if(dist>=radius)continue;
      const coverage=settings.opacity*(dist<=inner?1:
        Math.max(0,1-(dist-inner)/Math.max(.01,radius-inner)));
      const index=py*width+px,prior=out[index]!;
      out[index]=settings.mode==='add'
        ?Math.round(prior+(255-prior)*coverage)
        :Math.round(prior*(1-coverage));
    }
  };
  // Interpolate dots to avoid gaps when events are sparse or sampling is delayed.
  const step=Math.max(1,settings.size*.23);
  for(let i=from;i<points.length;i++){
    const current=points[i]!;
    if(!Number.isFinite(current.x)||!Number.isFinite(current.y)||!Number.isFinite(current.pressure))
      throw Error('選択ブラシの位置が正しくありません。');
    const prior=points[Math.max(0,i-1)]!,distance=Math.hypot(current.x-prior.x,current.y-prior.y);
    const count=Math.min(10000,Math.max(1,Math.ceil(distance/step)));
    for(let k=1;k<=count;k++){
      const t=k/count;
      paint(prior.x+(current.x-prior.x)*t,prior.y+(current.y-prior.y)*t,prior.pressure+(current.pressure-prior.pressure)*t);
    }
  }
}
