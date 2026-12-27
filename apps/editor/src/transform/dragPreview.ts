import {motionMesh,type MotionLayers} from './motionMesh';
import {followerUnits} from './motionCoverage';
import {quadrilateralMapping} from './quadrilateral';
import type {Transform} from './geometry';
import type {TransformSource} from './panel';
import {projectiveMip,mapMip,useHalfPlane} from './motionWindow';

// Document coordinates throughout. The parent applies the viewport transform.
// Static and moving canvases are immutable until this editing session ends.
export function dragPreview(source:TransformSource,pixels:Uint8Array|undefined,protection=()=>false){
  const {width,height,selection,underlay,drawing}=source;
  const frame=document.createElement('div'),plane=document.createElement('div');
  frame.dataset.dragPreview='';
  frame.style.cssText='position:absolute;left:0;top:0;overflow:hidden;pointer-events:none;transform-origin:0 0;z-index:3';
  frame.style.width=width+'px';frame.style.height=height+'px';
  if(!source.stage)frame.style.opacity='.8';
  plane.style.cssText='position:absolute;inset:0;transform-origin:0 0;will-change:transform';
  const raw=pixels&&new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer,pixels.byteOffset,pixels.byteLength),width,height);
  const bounds=pixels&&!selection&&(source.lease||pixels!==source.pixels)?{x:0,y:0,width,height}:source.bounds;
  const x0=Math.max(0,Math.floor(bounds.x)),y0=Math.max(0,Math.floor(bounds.y));
  const x1=Math.min(width,Math.ceil(bounds.x+bounds.width)),y1=Math.min(height,Math.ceil(bounds.y+bounds.height));
  type Piece={x:number;y:number;w:number;h:number;fixed:boolean;canvas?:HTMLCanvasElement};
  const tiles:Piece[]=[];
  let feathered=false;
  const backdrop=document.createElement('div');
  backdrop.style.cssText='position:absolute;inset:0';
  frame.append(backdrop,plane);
  function split(x:number,y:number,right:number,bottom:number,fixed:boolean){
    const side=Math.max(right-x,bottom-y);
    const step=side>4096?1024:Math.max(1,side);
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
    if(!image)source.lease!.draw(ctx,x,y);
    else if(!selection||left>=right||top>=bottom)ctx.putImageData(image,-x,-y,x,y,w,h);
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
          if(a&&a!==255)feathered=true;
          dst[q+3]=dst[q+3]!*(fixed?255-a:a)/255;
        }
      }
      ctx.putImageData(patch,left-x,top-y);
    }
    // The fixed pieces may be created after motion begins. Their parent
    // always precedes the moving plane, independently of tile arrival order.
    if(fixed||!small?.canvas.parentNode)(fixed?backdrop:plane).append(canvas);
    piece.canvas=canvas;
  }
  const large=tiles.length>(selection?2:1);
  const motion=source.stage?.motion;
  const layers:MotionLayers={
    clip:motion?.clip,opacity:motion?.opacity??1,
    followers:motion?.followers??[],steps:motion?.steps??[],
    mask:source.motionMask?.enabled&&source.motionMask.density?source.motionMask:undefined,linked:!!source.maskLink
  };
  const compositing=!!(layers.mask||layers.clip||layers.followers.length);
  let pose:Transform|undefined;
  let warp:ReturnType<typeof motionMesh>,unavailable=false;
  let generation=0;
  function release(){
    generation++;warp?.release();warp=undefined;
    if(small){small.canvas.oncontextlost=null;small.canvas.width=small.canvas.height=1;small=undefined;}
  }
  function cancel(){generation++;pose=undefined;warp?.cancel();}
  function deform(t:Transform,valid:()=>boolean,refresh:boolean,prime:boolean){
    if(large||unavailable||layers.followers.length>followerUnits.length)return false;
    if(t.mode==='liquify'&&!selection&&!underlay&&!compositing&&drawing.softwareRaster){
      const scale=(drawing.viewState?.zoom??1)*(devicePixelRatio||1);
      // The CPU can update only the changed rectangle. Keep the full GPU
      // viewport path if the software plane would undersample the view.
      if(scale<=1&&Math.ceil(width*scale)*Math.ceil(height*scale)<=512*1024)return false;
    }
    if(!warp){
      const piece=tiles.find(p=>!p.fixed);
      if(!piece)return false;
      // A cut-out needs both canvases to discover feathered mask pixels.
      // A single plane need not be materialised again on a mode change.
      if(selection||underlay||compositing)for(const p of tiles)if(!p.canvas)put(p);
      const input=piece.canvas&&(!small||compositing||selection||underlay)?piece.canvas:{
        width:piece.w,height:piece.h,
        plane(half:boolean){
          if(half&&!declined&&(!small||small.step===2)){
            try{
              const mip=reduced(piece,2);
              if(mip)return mip.canvas;
            }catch{/* Snapshot the full source when 2D reduction fails. */}
          }
          if(!piece.canvas)put(piece);
          return piece.canvas!;
        }
      };
      // Fixed paint needs the same clip and opacity as the moving paint.
      // For an ordinary layer the static canvas can remain on the compositor.
      const fixed=compositing||feathered?backdrop.querySelector('canvas')??undefined:undefined;
      warp=motionMesh(input,piece.x,piece.y,width,height,drawing,layers,fixed,
        fixed&&!underlay?selection?.alpha:undefined,t);
    }
    if(!warp){unavailable=true;return false;}
    const ticket=++generation;
    const result=warp.move(t,protection(),()=>ticket===generation&&valid(),refresh,prime);
    if(!result)return false;
    return result.then(ok=>{
      if(!ok||!warp||ticket!==generation)return false;
      if(warp.canvas.parentNode!==frame)frame.append(warp.canvas);
      if(layers.followers.length&&!frame.hasAttribute('data-with-clip'))frame.dataset.withClip='';
      plane.style.display='none';
      if(compositing||feathered)backdrop.style.display='none';
      pose=t;
      return true;
    });
  }
  // At small zoom levels a full document-sized compositor plane can
  // dominate the first several frames. Pre-filter once, only when its
  // complete footprint is below the screen's sample grid. Use exact 2:1
  // bilinear reductions of premultiplied colours, never subsampling.
  type Small={canvas:HTMLCanvasElement;step:number};
  let small:Small|undefined,declined=false;
  function reduced(piece:Piece,step:number){
    if(small&&small.step<=step)return small;
    const {x,y,w,h}=piece;
    // Draw a proven renderer snapshot directly while the screen still
    // shows this exact revision. A held draft has its own detached source.
    const shown=raw?undefined:source.lease?.projected();
    if(!shown&&!piece.canvas)put(piece);
    let input=shown??piece.canvas!,left=shown?x:0,top=shown?y:0;
    for(let k=2;k<=step;k*=2){
      const next=document.createElement('canvas');
      next.width=w/k;next.height=h/k;
      const ctx=next.getContext('2d');
      if(!ctx||ctx.isContextLost?.())return;
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='low';
      ctx.drawImage(input,left,top,2*next.width,2*next.height,0,0,next.width,next.height);
      if(input!==shown&&input!==piece.canvas)input.width=input.height=1;
      input=next;left=top=0;
    }
    input.style.cssText='position:absolute;left:0;top:0;max-width:none;max-height:none;aspect-ratio:auto;background:transparent;transform-origin:0 0;will-change:transform;width:'+input.width+'px;height:'+input.height+'px';
    const old=small;
    small={canvas:input,step};
    if(old){old.canvas.oncontextlost=null;old.canvas.width=old.canvas.height=1;}
    input.oncontextlost=()=>{
      if(small?.canvas!==input)return;
      declined=true;
      if(pose&&source.valid())void move(pose,false,source.valid,true);
    };
    return small;
  }
  function showReduced(t:Transform,matrix:number[]|undefined,a:number,b:number,c:number,d:number,e:number,f:number){
    if(declined||large||selection||underlay||!source.stage||t.interpolation==='nearest')return false;
    const piece=tiles[0],zoom=(drawing.viewState?.zoom??1)*(window.devicePixelRatio||1);
    if(!piece||piece.w*piece.h<2_097_152||((piece.w|piece.h)&1))return false;
    const fit=(scale:number)=>matrix?projectiveMip(matrix,piece,scale):useHalfPlane(t,scale);
    if(!fit(zoom))return false;
    const step=!((piece.w|piece.h)&3)&&fit(zoom*2)?4:2;
    let mip:Small|undefined;
    try{mip=reduced(piece,step);}catch{/* Native fallback below. */}
    if(!mip){declined=true;return false;}
    const {canvas,step:s}=mip,{x,y}=piece;
    if(canvas.parentNode!==plane){
      plane.replaceChildren(canvas);
      plane.style.willChange='';
      plane.style.width=canvas.width+'px';plane.style.height=canvas.height+'px';
    }
    plane.style.transform=matrix?'matrix3d('+mapMip(matrix,piece,s).join(',')+')':
      'matrix('+[s*a,s*b,s*c,s*d,e+a*x+c*y,f+b*x+d*y].join(',')+')';
    return true;
  }
  function move(t:Transform,preparing=false,valid=source.valid,refresh=false,prime=false){
    if(t.mode==='mesh-grid'||t.mode==='cage'||t.mode==='free'||t.mode==='liquify')return deform(t,valid,refresh,prime);
    if(compositing){
      const pending=deform(t,valid,refresh,prime);
      // Preparing starts a single upload. An unavailable GL context must
      // never leave a recurring idle animation loop.
      return preparing||pending;
    }
    generation++;
    if(warp){warp.cancel();warp.canvas.remove();}
    if(frame.hasAttribute('data-with-clip'))delete frame.dataset.withClip;
    if(plane.style.display)plane.style.display='';
    if(backdrop.style.display)backdrop.style.display='';
    const deadline=preparing?performance.now()+5:Infinity;
    pose=t;
    const rad=t.angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
    const a=t.sx*cos,b=t.sx*sin,c=t.shear*cos-t.sy*sin,d=t.shear*sin+t.sy*cos;
    const e=t.cx+t.dx-a*t.cx-c*t.cy,f=t.cy+t.dy-b*t.cx-d*t.cy;
    const quad=t.mode==='projective'||t.mode==='skew'?t.quadrilateral:null;
    const mapping=quad?quadrilateralMapping(quad.bounds,quad.corners,'projective'):null;
    const matrix=mapping?.cssMatrix!();
    if(showReduced(t,matrix,a,b,c,d,e,f))return true;
    if(small&&small.canvas.parentNode===plane){
      const piece=tiles[0]!;
      if(!piece.canvas)put(piece);
      plane.replaceChildren(piece.canvas!);
      plane.style.willChange='transform';plane.style.width=plane.style.height='';
    }
    plane.style.transform=matrix?'matrix3d('+matrix.join(',')+')':'matrix('+[a,b,c,d,e,f].join(',')+')';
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
  return {frame,move,release,cancel,refresh:()=>{if((large||warp||small)&&pose)void move(pose,false,source.valid,true);}};
}
