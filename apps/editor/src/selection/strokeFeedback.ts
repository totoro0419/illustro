import type {Sample,FoundationPreset} from '@illustro/brush-rt';
import type {MaskData} from './mask';

// Bridge input to the asynchronous brush renderer. Cache the selection once,
// then clip just the newly covered rectangle. Never touch committed pixels.
export class SelectionFeedback{
  private mask:MaskData|null=null;
  private stencil=document.createElement('canvas');
  private ink=document.createElement('canvas');
  private previous:Sample|null=null;
  private size=1;
  private scale=1;
  private host:HTMLElement|null=null;
  start(mask:MaskData,brush:FoundationPreset,host:HTMLElement,first:Sample){
    const {width,height}=mask;
    const k=this.scale=Math.min(1,1600/Math.max(width,height));
    const w=Math.ceil(width*k),h=Math.ceil(height*k);
    if(mask!==this.mask){
      this.mask=mask;this.stencil.width=w;this.stencil.height=h;
      const coverage=new ImageData(w,h);
      for(let y=0;y<h;y++){
        const row=Math.floor((y+.5)*height/h)*width;
        for(let x=0;x<w;x++)coverage.data[4*(y*w+x)+3]=mask.alpha[row+Math.floor((x+.5)*width/w)]!;
      }
      this.stencil.getContext('2d')!.putImageData(coverage,0,0);
    }
    const c=this.ink;
    if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
    const ctx=c.getContext('2d')!;ctx.clearRect(0,0,w,h);
    c.style.cssText='background:transparent;aspect-ratio:auto;position:absolute;pointer-events:none;left:0;top:0;transform-origin:0 0;z-index:3';
    c.style.width=width+'px';c.style.height=height+'px';c.dataset.selectedInk='';
    c.style.opacity=String(brush.opacity);
    this.size=brush.size;
    ctx.strokeStyle=brush.blend==='erase'?'rgba(255,255,255,.75)':'rgb('+brush.color.map(v=>Math.round(v*255)).join(',')+')';
    ctx.lineCap=ctx.lineJoin='round';
    this.host=host;host.append(c);this.previous=null;this.add([first]);
    return c;
  }
  add(samples:Sample[]){
    const c=this.ink,k=this.scale;
    if(!this.host||!samples.length)return;
    const ctx=c.getContext('2d')!;
    let x0=c.width,y0=c.height,x1=0,y1=0;
    for(const p of samples){
      const last=this.previous??p;
      const size=Math.max(1,this.size*k*(p.pointerType==='pen'&&p.pressure?Math.sqrt(p.pressure):1));
      ctx.lineWidth=size;ctx.beginPath();ctx.moveTo(last.x*k,last.y*k);
      ctx.lineTo(p.x*k+(last===p ? .01 : 0),p.y*k);ctx.stroke();
      const r=size/2+2;
      x0=Math.min(x0,Math.min(p.x,last.x)*k-r);y0=Math.min(y0,Math.min(p.y,last.y)*k-r);
      x1=Math.max(x1,Math.max(p.x,last.x)*k+r);y1=Math.max(y1,Math.max(p.y,last.y)*k+r);
      this.previous=p;
    }
    const x=Math.max(0,Math.floor(x0)),y=Math.max(0,Math.floor(y0));
    const w=Math.min(c.width,Math.ceil(x1))-x,h=Math.min(c.height,Math.ceil(y1))-y;
    if(w<=0||h<=0)return;
    ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
    ctx.globalCompositeOperation='destination-in';ctx.drawImage(this.stencil,x,y,w,h,x,y,w,h);ctx.restore();
  }
  presented(){
    if(!this.host)return;
    // The renderer now owns the textured trail. Keep bridging new samples.
    this.ink.getContext('2d')!.clearRect(0,0,this.ink.width,this.ink.height);
  }
  stop(){this.ink.remove();this.host=null;this.previous=null;}
  clear(){if(!this.mask)return;this.stop();this.mask=null;this.stencil.width=this.ink.width=1;}
}
