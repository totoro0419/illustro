import type {Transform} from './geometry';
import type {TransformSource} from './panel';

// Build the stationary and moving parts once per source. Only a CSS matrix
// changes on input, including when the transform worker is still busy.
export function dragPreview(source:TransformSource,pixels:Uint8Array){
  const {width,height,selection,underlay}=source;
  const k=Math.min(1,1440/Math.max(width,height));
  const w=Math.ceil(width*k),h=Math.ceil(height*k);
  const frame=document.createElement('div');
  frame.dataset.dragPreview='';
  frame.style.cssText='position:absolute;left:0;top:0;overflow:hidden;pointer-events:none;transform-origin:0 0;z-index:3';
  frame.style.width=width+'px';frame.style.height=height+'px';
  frame.style.opacity=String(source.replacementOpacity??.8);
  const moving=new ImageData(w,h),fixed=selection||underlay?new ImageData(w,h):null;
  for(let y=0;y<h;y++){
    const row=Math.floor((y+.5)*height/h)*width;
    for(let x=0;x<w;x++){
      const i=row+Math.floor((x+.5)*width/w),p=i*4,q=(y*w+x)*4;
      const a=selection?selection.alpha[i]!/255:1;
      for(let j=0;j<3;j++)moving.data[q+j]=pixels[p+j]!;
      moving.data[q+3]=pixels[p+3]!*a;
      if(fixed&&selection){
        for(let j=0;j<3;j++)fixed.data[q+j]=pixels[p+j]!;
        fixed.data[q+3]=pixels[p+3]!*(1-a);
      }
    }
  }
  function layer(image:ImageData){
    const c=document.createElement('canvas');c.width=w;c.height=h;
    c.style.cssText='background:transparent;aspect-ratio:auto;position:absolute;inset:0;width:100%;height:100%;transform-origin:0 0';
    c.getContext('2d')!.putImageData(image,0,0);frame.append(c);return c;
  }
  if(fixed){underlay?.(fixed.data,w,h);layer(fixed);}
  const tile=layer(moving);
  return {frame,move(t:Transform){
    const rad=t.angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
    const a=t.sx*cos,b=t.sx*sin,c=t.shear*cos-t.sy*sin,d=t.shear*sin+t.sy*cos;
    tile.style.transform='matrix('+[a,b,c,d,t.cx+t.dx-a*t.cx-c*t.cy,t.cy+t.dy-b*t.cx-d*t.cy].join(',')+')';
  }};
}
