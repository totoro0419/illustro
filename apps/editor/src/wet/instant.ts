import type {WetDab} from './dynamics';
import type {Area,WetSettings} from './paint';

// Contact-only approximation. Never fed back into the physical brush.
// The exact path (including stamp spacing and water radius) is shared.
export function contact(area:Area,pixels:Uint8ClampedArray,source:Uint8ClampedArray,
  selection:Uint8Array|null,lock:boolean,s:WetSettings,d:WetDab){
  const {width:w,height:h}=area,{r,tx,ty,water}=d;
  const {mode,flat=0,fibres=0,color}=s;
  const cx=d.x-area.x,cy=d.y-area.y,extent=flat>.45?1.2*r:r;
  const x0=Math.max(0,Math.floor(cx-extent)),x1=Math.min(w,Math.ceil(cx+extent));
  const y0=Math.max(0,Math.floor(cy-extent)),y1=Math.min(h,Math.ceil(cy+extent));
  const short=1/Math.max(.8,r*(1-.78*flat)),long=1/r;
  const anchor=(Math.max(0,Math.min(h-1,Math.floor(cy-d.dy)))*w+Math.max(0,Math.min(w-1,Math.floor(cx-d.dx))))*4;
  const pickup=mode==='smudge'?1:mode==='blur'?.5:(s.pickup??.3)*(1-d.pigment);
  const sample=mode==='smudge'?pixels:source;
  const ink=mode==='water'?d.pigment*(1-.45*water):d.pigment;
  const wet=mode==='water',drag=mode==='smudge',blur=mode==='blur';
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const dx=x+.5-cx,dy=y+.5-cy,u=(dx*tx+dy*ty)*short,v=(dy*tx-dx*ty)*long;
    const q=flat>.45?u*u*u*u+v*v*v*v:u*u+v*v;
    if(q>=1)continue;
    const j=y*w+x,i=j*4,old=pixels[i+3]!/255,mask=selection?selection[j]!/255:1;
    if(!mask||lock&&!old)continue;
    const dist=flat>.45?Math.sqrt(Math.sqrt(q)):Math.sqrt(q);
    const noise=((Math.imul(x+area.x,5011)^Math.imul(y+area.y,3301))&255)/255;
    const bristle=fibres?1-fibres*((Math.floor(v*r*1.2)*3691)&255)/290:1;
    const weight=s.strength*mask*bristle*Math.min(1,(1-dist)/.6);
    const a=drag||blur?0:ink*(1-s.grain*(1-noise))*(wet?Math.min(1,(1-dist)*(1+2*s.diffusion+water*.8)):1);
    const at=drag?(Math.max(0,Math.min(h-1,y-Math.round(d.dy)))*w+Math.max(0,Math.min(w-1,x-Math.round(d.dx))))*4:anchor;
    const from=sample[at+3]!/255*pickup;
    const amount=weight*(wet?.62-.25*s.absorb:drag||blur?1:.65);
    const side=blur?(y*w+Math.max(0,Math.min(w-1,x+(dx>0?-1:1)*d.sampleStep)))*4:at;
    const other=blur?source[side+3]!/510:0;
    const alpha=a+(from+other)*(1-a);
    const rest=old*(1-amount*(wet||drag||blur?1:alpha)),total=rest+alpha*amount;
    if(!total&&lock)continue;
    for(let k=0;k<3;k++){
      const paint=(color[k]??0)*a+(sample[at+k]!*from+source[side+k]!*other)*(1-a);
      pixels[i+k]=total?(pixels[i+k]!*rest+paint*amount)/total:0;
    }
    if(!lock)pixels[i+3]=total*255;
  }
}
