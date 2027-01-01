/** C06 screen-space selection preview. Samples the real mask at visible zoom. */
import type {BrushSurface} from '../brushSurface';
import {SelectionBrushDraft} from './gesture';
import {type SelectionBrushPoint,type SelectionShape,type CombineMode,type MaskData} from './mask';

// Keep the byte rounding of ImageData, including half-integer ties, and
// use native-endian words for the two shading ramps and boundary colours.
function palette(shade:boolean){
  const colors=new Uint8ClampedArray(256*4);
  for(let a=0;a<256;a++)colors.set([28,shade?48:142,shade?86:241,shade?(255-a)*.42:a*.22],a*4);
  return new Uint32Array(colors.buffer);
}
const shadeColors=palette(true),draftColors=palette(false);
const border=new Uint32Array(Uint8Array.of(255,255,255,235,22,22,22,235).buffer);

export class SelectionOverlay{
  private readonly canvas:HTMLCanvasElement;
  private readonly ctx:CanvasRenderingContext2D|null;
  private mask:MaskData|null=null;
  private visible=true;
  shade=false;
  private draft:MaskData|null=null;
  private factor=1;
  private operation:CombineMode='replace';
  private readonly brushDraft=new SelectionBrushDraft();
  private scratch=document.createElement('canvas');
  private shapeAlpha=new Uint8Array(0);
  private columns=new Uint32Array(0);
  private shapeBounds:{x:number;y:number;right:number;bottom:number}|null=null;
  preview(width:number,height:number,mode:CombineMode,shape:SelectionShape|null,
    brush?:{points:SelectionBrushPoint[];size:number;opacity:number;hardness:number}){
    const k=this.factor=Math.min(1,960/Math.max(width,height));
    const w=Math.ceil(width*k),h=Math.ceil(height*k);
    this.operation=mode;this.shapeBounds=null;
    if(brush){
      this.draft=this.brushDraft.render(w,h,k,brush);
    }else if(shape){
      this.brushDraft.clear();
      if(this.shapeAlpha.length!==w*h)this.shapeAlpha=new Uint8Array(w*h);
      else this.shapeAlpha.fill(0);
      const alpha=this.shapeAlpha;
      const c=this.scratch;
      if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
      const ctx=c.getContext('2d',{willReadFrequently:true})!;
      ctx.setTransform(k,0,0,k,0,0);ctx.clearRect(0,0,w/k,h/k);ctx.beginPath();
      let left=width,top=height,right=0,bottom=0;
      if('points' in shape){
        for(const p of shape.points){
          ctx.lineTo(p.x,p.y);
          left=Math.min(left,p.x);top=Math.min(top,p.y);
          right=Math.max(right,p.x);bottom=Math.max(bottom,p.y);
        }
      }else{
        left=shape.x;top=shape.y;right=left+shape.width;bottom=top+shape.height;
        if(shape.type==='ellipse')ctx.ellipse(left+shape.width/2,top+shape.height/2,shape.width/2,shape.height/2,0,0,Math.PI*2);
        else ctx.rect(left,top,shape.width,shape.height);
      }
      ctx.fill('evenodd');
      // Keep the original transform and sampling grid. Only read back the
      // part that could contain the shape, including its antialias fringe.
      const x=Math.max(0,Math.floor(left*k)-2),y=Math.max(0,Math.floor(top*k)-2);
      const rw=Math.min(w,Math.ceil(right*k)+2)-x,rh=Math.min(h,Math.ceil(bottom*k)+2)-y;
      if(rw>0&&rh>0){
        const bytes=ctx.getImageData(x,y,rw,rh).data;
        for(let j=0,p=3;j<rh;j++){
          let offset=(y+j)*w+x;
          for(let i=0;i<rw;i++,p+=4)alpha[offset++]=bytes[p]!;
        }
      }
      this.shapeBounds={x,y,right:x+rw,bottom:y+rh};
      this.draft={width:w,height:h,alpha};
    }
    // The gesture already runs in a display callback. Consume any pending
    // view repaint now so the preview is visible beside its guide.
    this.canvas.hidden=!this.visible;
    if(this.frame){cancelAnimationFrame(this.frame);this.frame=0;}
    this.render();
  }
  private frame=0;
  private image:ImageData|null=null;
  private coverage=new Uint8Array(0);
  private readonly resize=()=>this.updateView();

  constructor(private readonly viewport:HTMLElement,private readonly surface:()=>BrushSurface|null){
    this.canvas=document.createElement('canvas');
    this.canvas.className='c06-mask-preview';
    this.canvas.setAttribute('aria-hidden','true');
    this.canvas.style.cssText='position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:6;';
    this.canvas.hidden=true;
    viewport.append(this.canvas);
    this.ctx=this.canvas.getContext('2d',{alpha:true});
    window.addEventListener('resize',this.resize);
  }
  setVisible(visible:boolean){
    this.visible=visible;
    this.canvas.hidden=!visible||!this.mask;
    if(visible)this.updateView();
  }
  set(mask:MaskData|null){
    this.brushDraft.clear();this.mask=mask;this.draft=null;
    this.canvas.hidden=!this.visible||!mask;
    this.updateView();
  }
  updateView(){
    if(this.frame||!this.visible||(!this.mask&&!this.draft)||!this.ctx||this.canvas.hidden)return;
    // One repaint per display frame, no full-artwork mask scaling or GPU readback.
    this.frame=requestAnimationFrame(()=>{this.frame=0;this.render();});
  }
  private render(){
    const drawing=this.surface(),mask=this.mask,ctx=this.ctx;
    const draft=this.draft,dimensions=drawing?.selectionDimensions;
    if(!drawing||!dimensions||(!mask&&!draft)||!ctx||this.canvas.hidden)return;
    const cssWidth=this.viewport.clientWidth,cssHeight=this.viewport.clientHeight;
    if(cssWidth<=0||cssHeight<=0)return;
    // The displayed canvas (not the whole 4000px artwork) determines work.
    // At a 1:1 zoom this retains individual artwork pixels.
    const width=Math.max(1,Math.ceil(cssWidth)),height=Math.max(1,Math.ceil(cssHeight));
    if(this.canvas.width!==width||this.canvas.height!==height||!this.image){
      this.canvas.width=width;this.canvas.height=height;
      this.image=ctx.createImageData(width,height);
    }else this.image.data.fill(0);
    const data=new Uint32Array(this.image.data.buffer);
    const o=drawing.screenToDocument({x:0,y:0});
    const right=drawing.screenToDocument({x:cssWidth,y:0});
    const down=drawing.screenToDocument({x:0,y:cssHeight});
    const stepXx=(right.x-o.x)/width,stepXy=(right.y-o.y)/width;
    const stepYx=(down.x-o.x)/height,stepYy=(down.y-o.y)/height;
    const {width:mw,height:mh}=dimensions;
    if(this.coverage.length!==width*height)this.coverage=new Uint8Array(width*height);
    else this.coverage.fill(0);
    const coverage=this.coverage;
    const colors=this.shade?shadeColors:draft?draftColors:null,mode=this.operation,k=this.factor;
    const source=draft&&mode==='replace'?undefined:mask?.alpha;
    const combine=(a:number,b:number)=>!draft?a:mode==='replace'?b:mode==='add'?Math.max(a,b):
      mode==='subtract'?Math.max(0,a-b):mode==='xor'?Math.abs(a-b):Math.round(a*b/255);
    let edgeLeft=0,edgeRight=width,edgeTop=0,edgeBottom=height;
    if(stepXy===0&&stepYx===0){
      // At ordinary zoom/pan every row uses the very same x coordinates.
      // Accumulate steps as in the affine loop so pixel-boundary ties match.
      if(this.columns.length!==width*2)this.columns=new Uint32Array(width*2);
      const columns=this.columns;
      let start=width,end=0;
      const replace=draft&&mode==='replace',bounds=replace?this.shapeBounds:null;
      if(bounds){edgeLeft=width;edgeRight=0;edgeTop=height;edgeBottom=0;}
      for(let x=0,sx=o.x+.5*stepXx;x<width;x++,sx+=stepXx){
        if(sx<0||sx>=mw)continue;
        start=Math.min(start,x);end=x+1;
        const u=Math.floor(sx*k);
        columns[x]=Math.floor(sx);columns[x+width]=u;
        if(bounds&&u>=bounds.x&&u<bounds.right){
          edgeLeft=Math.min(edgeLeft,x);edgeRight=x+1;
        }
      }
      for(let y=0;y<height;y++){
        const sy=o.y+(y+.5)*stepYy;
        if(sy<0||sy>=mh)continue;
        const v=Math.floor(sy*k),row=Math.floor(sy)*mw,preview=draft?v*draft.width:0;
        if(replace){
          const left=bounds?edgeLeft:start,right=bounds?edgeRight:end;
          if(bounds){
            // Even fully transparent values have a defined RGB palette.
            // A row fill keeps those bytes without resampling empty space.
            data.fill(colors![0]!,y*width+start,y*width+end);
            if(v<bounds.y||v>=bounds.bottom)continue;
            edgeTop=Math.min(edgeTop,y);edgeBottom=y+1;
          }
          for(let x=left,i=y*width+x;x<right;x++,i++){
            const value=draft.alpha[preview+columns[x+width]!]??0;
            coverage[i]=value;
            data[i]=colors![value]!;
          }
          continue;
        }
        for(let x=start,i=y*width+x;x<end;x++,i++){
          const a=source?.[row+columns[x]!]??0;
          const b=draft?.alpha[preview+columns[x+width]!]??0;
          const value=combine(a,b);
          coverage[i]=value;
          if(colors)data[i]=colors[value]!;
        }
      }
    }else for(let y=0;y<height;y++){
      let sx=o.x+(y+.5)*stepYx+.5*stepXx,sy=o.y+(y+.5)*stepYy+.5*stepXy;
      for(let x=0;x<width;x++,sx+=stepXx,sy+=stepXy){
        if(sx<0||sy<0||sx>=mw||sy>=mh)continue;
        const a=source?.[Math.floor(sy)*mw+Math.floor(sx)]??0;
        const b=draft?.alpha[Math.floor(sy*k)*draft.width+Math.floor(sx*k)]??0;
        const value=combine(a,b),i=y*width+x;
        coverage[i]=value;
        if(colors)data[i]=colors[value]!;
      }
    }
    for(let y=edgeTop;y<edgeBottom;y++)for(let x=edgeLeft,i=y*width+x;x<edgeRight;x++,i++){
      const a=coverage[i]!;
      if(!a)continue;
      const t=Math.min(128,a);
      if(x&&x<width-1&&y&&y<height-1&&coverage[i-1]!>=t&&coverage[i+1]!>=t&&coverage[i-width]!>=t&&coverage[i+width]!>=t)continue;
      data[i]=border[((x+y)&4)>>>2]!;
    }
    ctx.putImageData(this.image,0,0);
  }
  destroy(){
    if(this.frame)cancelAnimationFrame(this.frame);
    window.removeEventListener('resize',this.resize);
    this.columns=new Uint32Array(0);this.shapeAlpha=new Uint8Array(0);this.draft=null;
    this.brushDraft.clear();this.canvas.remove();this.image=null;this.mask=null;this.coverage=new Uint8Array(0);
  }
}
