// The drag guide is an overlay, independent of document pixels. A CSS
// drop-shadow on a viewport-sized SVG can re-blur the entire view even
// when all handles translate together. Keep the same blue glow behind the
// SVG and move it with the outline. Re-rasterize only when its shape changes.
export class SnapGlow{
  private sheet:HTMLCanvasElement|undefined;
  private path='';
  private ratio=0;
  dispose(){
    this.sheet?.remove();
    this.sheet=undefined;
  }
  visibility(visible:boolean){
    if(this.sheet)this.sheet.style.visibility=visible?'visible':'hidden';
  }
  sync(svg:SVGSVGElement,active:boolean){
    if(!active){
      if(this.sheet)this.sheet.hidden=true;
      if(svg.style.filter)svg.style.filter='';
      return;
    }
    const path=svg.children[0]?.getAttribute('d');
    if(!path)return;
    const ratio=devicePixelRatio||1;
    if(this.sheet&&this.path===path&&this.ratio===ratio){
      if(this.sheet.hidden)this.sheet.hidden=false;
      this.sheet.style.transform=svg.style.transform;
      return;
    }
    const circles=Array.from(svg.children).slice(1).map(e=>({
      x:Number(e.getAttribute('cx')),y:Number(e.getAttribute('cy')),r:Number(e.getAttribute('r'))
    }));
    // Include dashed leaders and the 18px rotation guide. Very large or
    // mostly off-screen frames keep the clipped browser filter.
    const xs=circles.map(p=>p.x),ys=circles.map(p=>p.y);
    const left=Math.floor(Math.min(...xs))-48,top=Math.floor(Math.min(...ys))-48;
    const width=Math.ceil((Math.max(...xs)-left+48)*ratio);
    const height=Math.ceil((Math.max(...ys)-top+48)*ratio);
    const fallback=()=>{
      this.dispose();
      svg.style.filter='drop-shadow(0 0 2px #36a7ff)';
    };
    if(!Number.isFinite(width*height)||width*height>2097152||Math.max(width,height)>4096||typeof Path2D==='undefined')return fallback();
    const sheet=this.sheet??document.createElement('canvas');
    const ctx=sheet.getContext('2d',{willReadFrequently:true});
    if(!ctx)return fallback();
    if(sheet.width!==width)sheet.width=width;
    if(sheet.height!==height)sheet.height=height;
    ctx.resetTransform();ctx.clearRect(0,0,width,height);
    ctx.setTransform(ratio,0,0,ratio,-left*ratio,-top*ratio);
    ctx.lineWidth=2;
    ctx.strokeStyle=ctx.fillStyle=ctx.shadowColor='#36a7ff';
    ctx.shadowBlur=4*ratio;
    ctx.setLineDash([5,3]);ctx.stroke(new Path2D(path));
    ctx.beginPath();ctx.setLineDash([]);
    for(const {x,y,r} of circles){ctx.moveTo(x+r+1,y);ctx.arc(x,y,r+1,0,2*Math.PI);}
    ctx.fill();
    sheet.style.cssText='position:absolute;pointer-events:none;z-index:4;background:transparent;max-width:none;max-height:none;aspect-ratio:auto;will-change:transform';
    Object.assign(sheet.style,{left:left+'px',top:top+'px',width:width/ratio+'px',height:height/ratio+'px',
      transform:svg.style.transform,visibility:svg.style.visibility});
    if(svg.style.filter)svg.style.filter='';
    sheet.hidden=false;
    if(!this.sheet)svg.before(sheet);
    this.path=path;this.ratio=ratio;this.sheet=sheet;
  }
}
