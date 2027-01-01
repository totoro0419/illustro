// Non-affine worker output is in document space. Limit pixel count, not
// the long edge. Affine manipulation uses the native source directly.
export function progressiveTransformPreviewSize(
 width:number,height:number,viewportWidth:number,viewportHeight:number,devicePixelRatio=1,
 zoom=0,interactive=false
):{width:number;height:number}{
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1)
  throw Error('作品の大きさが正しくありません。');
 const dimension=Math.max(0,Number.isFinite(viewportWidth)?viewportWidth:0,Number.isFinite(viewportHeight)?viewportHeight:0);
 const ratio=Number.isFinite(devicePixelRatio)?Math.max(1,devicePixelRatio):1;
 const demand=zoom>0&&Number.isFinite(zoom)?zoom*ratio:Math.max(280,dimension*ratio)/Math.max(width,height);
 const budget=interactive?512*1024:4*1024*1024;
 const scale=Math.min(1,demand,Math.sqrt(budget/(width*height)));
 return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
