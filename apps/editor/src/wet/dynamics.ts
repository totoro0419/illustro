import type {Point,WetSettings} from './paint';
import {wetWidth} from './pressure';

const clamp=(n:number)=>Math.max(0,Math.min(1,n));
export type WetDab={
  x:number;y:number;r:number;tx:number;ty:number;dx:number;dy:number;
  take:number;water:number;pigment:number;sampleStep:number;halo:number;extentX:number;extentY:number;
};
export type DabBatch={dabs:WetDab[];processed:number};

// Discrete input, dab spacing and pigment depletion continue across both
// pointer events and work packets. A packet boundary is never a stroke end.
export class WetPath {
  private from?:Point;
  private previous?:Point;
  private tx=1;
  private ty=0;
  private remaining=0;
  private spacing=0;
  private charge=1;
  private count=0;
  constructor(private readonly settings:WetSettings){}
  private stamp(point:Point):WetDab{
    const {mode,size,pickup=.3,retention=.5,flat=0,load=1,diffusion}=this.settings;
    const {x,y}=point,previous=this.previous??point;
    const dx=x-previous.x,dy=y-previous.y,step=Math.hypot(dx,dy);
    const pressure=clamp(point.pressure??1),elapsed=(point.t??0)-(previous.t??0);
    const speed=elapsed>0?clamp(step/elapsed):.5;
    const mod=(base:number,byPressure=0,bySpeed=0)=>clamp(base+byPressure*(pressure-.5)*2+bySpeed*(speed-.5)*2);
    if(load<1)this.charge*=Math.exp(-step*(1-load)**2/Math.max(1,size*3));
    const water=mode==='water'?mod(this.settings.water??.5,this.settings.waterInput,this.settings.waterSpeed)*(.25+.75*this.charge):0;
    const pigment=mod(this.settings.pigment,this.settings.pigmentInput,this.settings.pigmentSpeed)*this.charge;
    const radius=wetWidth(this.settings,pressure)/2;
    const r=Math.max(.8,radius*(1+water*diffusion*.28));
    // Keep the same hair on each side across a reversal. Smooth the flat
    // axis independently from drag, which follows the real motion vector.
    if(step>0){
      const sign=dx*this.tx+dy*this.ty<0?-1:1;
      const blend=flat?Math.min(1,.45+step/r):1;
      const nx=this.tx+(dx/step*sign-this.tx)*blend,ny=this.ty+(dy/step*sign-this.ty)*blend;
      const len=Math.hypot(nx,ny)||1;
      this.tx=nx/len;this.ty=ny/len;
    }
    // Tighten spacing as the footprint contracts. The short axis of a flat
    // tip must still cover the distance to the next imprint.
    this.spacing=Math.max(.35,radius*(.42-.31*flat));
    const unit=Math.max(1,Math.round(radius*.45));
    const sampleStep=mode==='water'?Math.max(1,Math.round(diffusion*unit*(.5+water))):
      mode==='blur'?Math.max(1,Math.round(unit*(.3+1.75*diffusion))):0;
    const halo=mode==='smudge'?Math.ceil(step*(.6+retention)):sampleStep;
    // Project the ellipse / fourth-power tip once, shared by every
    // contacted preview block and by the exact worker stamp.
    let extentX=r,extentY=r;
    if(flat>.25&&r>8){
      const q=flat>.45?4/3:2,ax=this.tx,ay=this.ty,den=ax*ax+ay*ay;
      const iu=1/Math.max(.8,r*(1-flat*.78));
      extentX=(Math.abs(ax/iu)**q+Math.abs(ay*r)**q)**(1/q)/den;
      extentY=(Math.abs(ay/iu)**q+Math.abs(ax*r)**q)**(1/q)/den;
    }else if(flat>.45)extentX=extentY=1.2*r;
    this.previous=point;
    return {x,y,r,dx,dy,tx:this.tx,ty:this.ty,take:1-Math.exp(-step/(size*Math.max(.05,retention))*pickup*3),water,pigment,sampleStep,halo,extentX,extentY};
  }

  *batches(points:readonly Point[],final:boolean,budget:number|(()=>number)=98304):Generator<DabBatch>{
    let dabs:WetDab[]=[],work=0,limit=typeof budget==='number'?budget:budget();
    for(const point of points){
      if(!Number.isFinite(point.x)||!Number.isFinite(point.y))throw Error('筆の座標が正しくありません。');
      const start=this.from;
      if(!start){
        const dab=this.stamp(point);
        dabs.push(dab);work+=4*dab.r*dab.r;
        this.remaining=this.spacing;
      }else{
        const dx=point.x-start.x,dy=point.y-start.y,len=Math.hypot(dx,dy);
        while(this.remaining<=len&&len>0){
          if(work>=limit||dabs.length>=256){
            yield {dabs,processed:this.count};
            dabs=[];work=0;
            if(typeof budget!=='number')limit=budget();
          }
          const f=this.remaining/len,p=start.pressure??1,t=start.t??0;
          const dab=this.stamp({x:start.x+f*dx,y:start.y+f*dy,
            pressure:p+f*((point.pressure??1)-p),t:t+f*((point.t??0)-t)});
          dabs.push(dab);work+=4*dab.r*dab.r;
          this.remaining+=this.spacing;
        }
        this.remaining-=len;
      }
      this.from=point;
      this.count++;
    }
    if(final&&this.from&&this.remaining<this.spacing/2)dabs.push(this.stamp(this.from));
    if(dabs.length||points.length||final)yield {dabs,processed:this.count};
  }
}
