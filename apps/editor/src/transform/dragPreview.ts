import {quadrilateralMapping} from './quadrilateral';
import type {Transform} from './geometry';
import type {TransformSource} from './panel';

// Document coordinates throughout. The parent applies the viewport transform.
// Static and moving canvases are immutable until this editing session ends.
export function dragPreview(source:TransformSource,pixels:Uint8Array){
  const {width,height,selection,underlay,drawing}=source;
  const frame=document.createElement('div'),plane=document.createElement('div');
  frame.dataset.dragPreview='';
  frame.style.cssText='position:absolute;left:0;top:0;overflow:hidden;pointer-events:none;transform-origin:0 0;z-index:3';
  frame.style.width=width+'px';frame.style.height=height+'px';
  if(!source.stage)frame.style.opacity='.8';
  plane.style.cssText='position:absolute;inset:0;transform-origin:0 0;will-change:transform';
  const raw=new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer,pixels.byteOffset,pixels.byteLength),width,height);
  const bounds=pixels!==source.pixels&&!selection?{x:0,y:0,width,height}:source.bounds;
  const x0=Math.max(0,Math.floor(bounds.x)),y0=Math.max(0,Math.floor(bounds.y));
  const x1=Math.min(width,Math.ceil(bounds.x+bounds.width)),y1=Math.min(height,Math.ceil(bounds.y+bounds.height));
  type Piece={x:number;y:number;w:number;h:number;fixed:boolean;canvas?:HTMLCanvasElement};
  const tiles:Piece[]=[];
  const backdrop=document.createElement('div');
  backdrop.style.cssText='position:absolute;inset:0';
  frame.append(backdrop,plane);
  function split(x:number,y:number,right:number,bottom:number,fixed:boolean){
    const side=Math.max(right-x,bottom-y);
    const step=side>4096||(right-x)*(bottom-y)>6_000_000?1024:Math.max(1,side);
    for(let j=y;j<bottom;j+=step)for(let i=x;i<right;i+=step)
      tiles.push({x:i,y:j,w:Math.min(step,right-i),h:Math.min(step,bottom-j),fixed});
  }
  // Pasted artwork has a separate, untransformed backdrop.
  if(underlay){
    const base=new ImageData(width,height);
    underlay(base.data,width,height);
    put({x:0,y:0,w:width,h:height,fixed:true},base);
  }else if(selection)split(0,0,width,height,true);

  split(x0,y0,x1,y1,false);
  function put(piece:Piece,image=raw){
    const {x,y,w,h,fixed}=piece;
    const canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    canvas.style.cssText='position:absolute;max-width:none;max-height:none;background:transparent;aspect-ratio:auto;image-rendering:inherit;left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px';
    const ctx=canvas.getContext('2d')!;
    const left=Math.max(x,x0),top=Math.max(y,y0),right=Math.min(x+w,x1),bottom=Math.min(y+h,y1);
    if(!selection||left>=right||top>=bottom)ctx.putImageData(image,-x,-y,x,y,w,h);
    else{
      if(fixed)ctx.putImageData(image,-x,-y,x,y,w,h);
      // Only the masked intersection needs per-pixel work. No full-size
      // clone, readback, or nearest-neighbour decimation of thin linework.
      const patch=new ImageData(right-left,bottom-top);
      const dst=patch.data,mask=selection.alpha;
      for(let j=top,q=0;j<bottom;j++){
        let i=j*width+left;
        dst.set(image.data.subarray(i*4,(i+right-left)*4),q);
        for(let k=left;k<right;k++,q+=4,i++){
          const a=mask[i]!;
          dst[q+3]=dst[q+3]!*(fixed?255-a:a)/255;
        }
      }
      ctx.putImageData(patch,left-x,top-y);
    }
    // The fixed pieces may be created after motion begins. Their parent
    // always precedes the moving plane, independently of tile arrival order.
    (fixed?backdrop:plane).append(canvas);piece.canvas=canvas;
  }
  const large=tiles.length>(selection?2:1);
  let pose:Transform|undefined;
  function move(t:Transform,preparing=false){
    const deadline=preparing?performance.now()+5:Infinity;
    pose=t;
    const rad=t.angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
    const a=t.sx*cos,b=t.sx*sin,c=t.shear*cos-t.sy*sin,d=t.shear*sin+t.sy*cos;
    const e=t.cx+t.dx-a*t.cx-c*t.cy,f=t.cy+t.dy-b*t.cx-d*t.cy;
    const quad=t.mode==='projective'?t.quadrilateral:null;
    const mapping=quad?quadrilateralMapping(quad.bounds,quad.corners,'projective'):null;
    plane.style.transform=mapping?'matrix3d('+mapping.cssMatrix!().join(',')+')':'matrix('+[a,b,c,d,e,f].join(',')+')';
    plane.style.imageRendering=t.interpolation==='nearest'?'pixelated':'auto';
    const view=large?drawing.viewState:null;
    for(const piece of tiles){
      if(view){
        const {x,y,w,h,fixed}=piece;
        const screen=(u:number,v:number)=>drawing.documentToScreen(fixed?{x:u,y:v}:mapping?mapping.forward(u,v):{x:a*u+c*v+e,y:b*u+d*v+f});
        const corners=[screen(x,y),screen(x+w,y),screen(x,y+h),screen(x+w,y+h)];
        const outside=(pad:number)=>corners.every(p=>p.x< -pad)||corners.every(p=>p.y< -pad)||
          corners.every(p=>p.x>view.cssWidth+pad)||corners.every(p=>p.y>view.cssHeight+pad);
        if(outside(64)){
          if(piece.canvas&&outside(384)){piece.canvas.remove();delete piece.canvas;}
          continue;
        }
      }
      if(!piece.canvas){
        if(preparing&&performance.now()>deadline)return false;
        put(piece);
      }
    }
    return true;
  }
  return {frame,move,refresh:()=>{if(large&&pose)move(pose);}};
}
