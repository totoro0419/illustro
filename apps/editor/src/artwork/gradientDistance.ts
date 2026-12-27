/** Distances to the gradient mask boundary in *document* pixels.
 * Preview output can have a different X/Y reduction factor; measuring in
 * physical document units keeps radial color stops stable across aspect ratios.
 * Two chamfer passes require O(width*height) time and a single float buffer. */
export function gradientBoundaryDistance(
  alpha:Uint8Array,width:number,height:number,stepX=1,stepY=1
):Float32Array<ArrayBuffer>{
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<=0||height<=0||
     alpha.length!==width*height||!Number.isFinite(stepX)||!Number.isFinite(stepY)||
     stepX<=0||stepY<=0)throw Error('形状追従グラデーションの画像サイズが正しくありません。');
  return distancePlane(alpha,width,0,width,height,stepX,stepY);
}

function distancePlane(alpha:Uint8Array,stride:number,offset:number,width:number,height:number,stepX:number,stepY:number){
  const distances=new Float32Array(width*height);
  const diagonal=Math.hypot(stepX,stepY);
  for(let y=0;y<height;y++,offset+=stride){
    const row=y*width;
    for(let x=0;x<width;x++){
      if(!alpha[offset+x])continue;
      const i=row+x;
      let d=Math.min(x?distances[i-1]!+stepX:stepX,y?distances[i-width]!+stepY:stepY);
      // Nonnegative diagonal neighbours cannot improve a nearer edge.
      if(d>diagonal&&x&&y){
        d=Math.min(d,distances[i-width-1]!+diagonal);
        if(x+1<width)d=Math.min(d,distances[i-width+1]!+diagonal);
      }
      distances[i]=d;
    }
  }
  for(let y=height-1;y>=0;y--){
    const row=y*width;
    for(let x=width-1;x>=0;x--){
      const i=row+x;
      if(!distances[i])continue;
      let d=Math.min(distances[i]!,x+1<width?distances[i+1]!+stepX:stepX,
        y+1<height?distances[i+width]!+stepY:stepY);
      if(d>diagonal&&x+1<width&&y+1<height){
        d=Math.min(d,distances[i+width+1]!+diagonal);
        if(x)d=Math.min(d,distances[i+width-1]!+diagonal);
      }
      distances[i]=d;
    }
  }
  return distances;
}

/** Transparent margins cannot affect boundary distances. Keep the field only
 * inside the occupied rectangle, retaining document coordinates and scale. */
export function gradientBoundaryField(alpha:Uint8Array,width:number,height:number,stepX=1,stepY=1){
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||alpha.length!==width*height)
    throw Error('形状追従グラデーションの画像サイズが正しくありません。');
  let left=width,top=height,right=0,bottom=0;
  for(let y=0;y<height;y++){
    const start=y*width;
    // Only the first and last covered pixel can expand this row's bounds.
    let first=0,last=width;
    while(first<width&&!alpha[start+first])first++;
    if(first===width)continue;
    while(last>first+1&&!alpha[start+last-1])last--;
    left=Math.min(first,left);right=Math.max(last,right);
    top=Math.min(top,y);bottom=y+1;
  }
  if(left>=right)return {left:0,top:0,width:0,height:0,values:new Float32Array(0)};
  const fieldWidth=right-left,fieldHeight=bottom-top;
  if(!Number.isFinite(stepX)||!Number.isFinite(stepY)||stepX<=0||stepY<=0)
    throw Error('形状追従グラデーションの画像サイズが正しくありません。');
  // Read the crop using its original row stride instead of copying the alpha plane.
  return {left,top,width:fieldWidth,height:fieldHeight,
    values:distancePlane(alpha,width,top*width+left,fieldWidth,fieldHeight,stepX,stepY)};
}
