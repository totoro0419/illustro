// Keep the SVG itself crisp. On mobile a live drop-shadow on that whole
// element may blur the entire viewport on every pointer event. Rasterize
// just the alpha geometry of the handles on one bounded software surface.
// A snapped pose often stays unchanged for several consecutive frames.
type View={cssWidth:number;cssHeight:number};
const filter='drop-shadow(0 0 2px #36a7ff)';
export function snapGlow(){
  let owner:HTMLElement|undefined,canvas:HTMLCanvasElement|undefined;
  let signature='',queued=false,active=false;
  function release(){
    if(owner?.style.filter)owner.style.filter='';
    if(canvas){canvas.remove();canvas.width=canvas.height=1;}
    canvas=owner=undefined;signature='';active=false;
  }
  function draw(frame:HTMLElement,view:View){
    const d=window.devicePixelRatio||1;
    const w=Math.ceil(view.cssWidth*d),h=Math.ceil(view.cssHeight*d);
    if(w<=0||h<=0||w*h>2097152||typeof Path2D==='undefined')return false;
    const path=frame.querySelector('path')?.getAttribute('d');
    if(!path)return false;
    const dots=Array.from(frame.querySelectorAll('circle'),c=>
      [Number(c.getAttribute('cx')),Number(c.getAttribute('cy')),Number(c.getAttribute('r'))] as const);
    const key=[w,h,d,path,...dots].join('|');
    if(canvas&&signature===key){canvas.hidden=false;return true;}
    const a=canvas??=document.createElement('canvas');
    if(a.width!==w)a.width=w;
    if(a.height!==h)a.height=h;
    const ctx=a.getContext('2d',{willReadFrequently:true});
    if(!ctx||!('filter' in ctx)||ctx.isContextLost?.())return false;
    a.hidden=false;
    a.setAttribute('aria-hidden','true');
    a.style.cssText='position:absolute;inset:0;width:100%;height:100%;background:transparent;pointer-events:none;z-index:4';
    if(!a.parentNode)frame.before(a);
    const shape=new Path2D(path);
    ctx.clearRect(0,0,w,h);
    ctx.save();
    ctx.scale(d,d);ctx.strokeStyle=ctx.fillStyle='#36a7ff';
    ctx.globalAlpha=.12;ctx.fill(shape);ctx.globalAlpha=1;
    ctx.lineWidth=2;ctx.setLineDash([5,3]);ctx.stroke(shape);ctx.setLineDash([]);
    for(const [x,y,r] of dots){
      ctx.beginPath();ctx.arc(x,y,r+1,0,2*Math.PI);ctx.fill();
    }
    ctx.restore();
    // Snapshot the unfiltered alpha once for this draw (including overlaps).
    ctx.save();ctx.filter='blur('+2*d+'px)';ctx.globalCompositeOperation='copy';
    ctx.drawImage(a,0,0);ctx.restore();
    signature=key;
    return true;
  }
  function show(frame:HTMLElement|null,on:boolean,view:View|null|undefined){
    if(!frame||!view){release();return;}
    if(frame!==owner){release();owner=frame;}
    active=on;
    if(!on){
      if(canvas)canvas.hidden=true;
      if(frame.style.filter)frame.style.filter='';
      return;
    }
    if(queued)return;
    // The handle coordinates are written synchronously after snap().
    queued=true;
    queueMicrotask(()=>{
      queued=false;
      if(!active||!owner)return;
      if(!owner.isConnected){release();return;}
      try{
        if(draw(owner,view)){if(owner.style.filter)owner.style.filter='';return;}
      }catch{/* Keep the regular CSS shadow on unsupported surfaces. */}
      if(canvas)canvas.hidden=true;
      owner.style.filter=filter;
    });
  }
  return {release,show};
}
