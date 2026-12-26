/** C06 screen-space selection preview. Samples the real mask at visible zoom. */
import type {BrushSurface} from '../brushSurface';
import {SelectionBrushDraft} from './gesture';
import {type SelectionBrushPoint,type SelectionShape,type CombineMode,type MaskData} from './mask';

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
  preview(width:number,height:number,mode:CombineMode,shape:SelectionShape|null,
    brush?:{points:SelectionBrushPoint[];size:number;opacity:number;hardness:number}){
    const k=this.factor=Math.min(1,960/Math.max(width,height));
    const w=Math.ceil(width*k),h=Math.ceil(height*k);
    this.operation=mode;
    if(brush){
      this.draft=this.brushDraft.render(w,h,k,brush);
    }else if(shape){
      this.brushDraft.clear();
      const alpha=new Uint8Array(w*h);
      const c=this.scratch;
      if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
      const ctx=c.getContext('2d',{willReadFrequently:true})!;
      ctx.setTransform(k,0,0,k,0,0);ctx.clearRect(0,0,w/k,h/k);ctx.beginPath();
      if('points' in shape)for(const p of shape.points)ctx.lineTo(p.x,p.y);
      else if(shape.type==='ellipse')ctx.ellipse(shape.x+shape.width/2,shape.y+shape.height/2,shape.width/2,shape.height/2,0,0,Math.PI*2);
      else ctx.rect(shape.x,shape.y,shape.width,shape.height);
      ctx.fill('evenodd');
      const bytes=ctx.getImageData(0,0,w,h).data;
      for(let i=0;i<alpha.length;i++)alpha[i]=bytes[i*4+3]!;
      this.draft={width:w,height:h,alpha};
    }
    this.canvas.hidden=!this.visible;this.updateView();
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
    const data=this.image.data;
    const o=drawing.screenToDocument({x:0,y:0});
    const right=drawing.screenToDocument({x:cssWidth,y:0});
    const down=drawing.screenToDocument({x:0,y:cssHeight});
    const stepXx=(right.x-o.x)/width,stepXy=(right.y-o.y)/width;
    const stepYx=(down.x-o.x)/height,stepYy=(down.y-o.y)/height;
    const {width:mw,height:mh}=dimensions;
    if(this.coverage.length!==width*height)this.coverage=new Uint8Array(width*height);
    else this.coverage.fill(0);
    const coverage=this.coverage;
    for(let y=0;y<height;y++){
      let sx=o.x+(y+.5)*stepYx+.5*stepXx,sy=o.y+(y+.5)*stepYy+.5*stepXy;
      for(let x=0;x<width;x++,sx+=stepXx,sy+=stepXy){
        if(sx<0||sy<0||sx>=mw||sy>=mh)continue;
        const a=mask?.alpha[Math.floor(sy)*mw+Math.floor(sx)]??0;
        const b=draft?.alpha[Math.floor(sy*this.factor)*draft.width+Math.floor(sx*this.factor)]??0;
        const value=!draft?a:this.operation==='replace'?b:this.operation==='add'?Math.max(a,b):
          this.operation==='subtract'?Math.max(0,a-b):this.operation==='xor'?Math.abs(a-b):Math.round(a*b/255);
        const i=y*width+x;
        coverage[i]=value;
        if(this.shade||draft){
          data[i*4]=28;data[i*4+1]=this.shade?48:142;data[i*4+2]=this.shade?86:241;
          data[i*4+3]=this.shade?(255-value)*.42:value*.22;
        }
      }
    }
    for(let i=0;i<coverage.length;i++){
      const a=coverage[i]!;
      if(!a)continue;
      const x=i%width,y=Math.floor(i/width),t=Math.min(128,a);
      if(x&&x<width-1&&y&&y<height-1&&coverage[i-1]!>=t&&coverage[i+1]!>=t&&coverage[i-width]!>=t&&coverage[i+width]!>=t)continue;
      const ink=((x+y)%8)<4?255:22;
      data[i*4]=data[i*4+1]=data[i*4+2]=ink;data[i*4+3]=235;
    }
    ctx.putImageData(this.image,0,0);
  }
  destroy(){
    if(this.frame)cancelAnimationFrame(this.frame);
    window.removeEventListener('resize',this.resize);
    this.brushDraft.clear();this.canvas.remove();this.image=null;this.mask=null;this.coverage=new Uint8Array(0);
  }
}
