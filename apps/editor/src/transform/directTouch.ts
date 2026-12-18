import type {Point,Transform} from './geometry';

// Contacts are in document coordinates. Rebase on contact changes, never on
// crossing a boundary. The tap threshold matches the history gesture listener.
export function directTouch(initial:Transform,corners:readonly Point[],zoom:number,
  resize:(i:number,p:Point)=>Transform,adjust:(t:Transform,kind:'move'|'pair'|'resize'|'rotate',finish:boolean)=>Transform,
  draw:(t:Transform,finish:boolean)=>readonly Point[]){
  const contacts=new Map<number,Point>(),starts=new Map<number,Point>();
  let base=initial,last=initial,handle=-1,moved=false,multi=false;
  const rebase=()=>{
    base=last;starts.clear();
    for(const [id,p] of contacts)starts.set(id,p);
  };
  function inside(p:Point){
    const cross=corners.slice(0,4).map((a,i)=>{
      const b=corners[(i+1)%4]!;
      return (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
    });
    return cross.every(n=>n>=0)||cross.every(n=>n<=0);
  }
  function begin(id:number,p:Point){
    if(!contacts.size){
      const hit=inside(p);
      let nearest=hit?Math.min(10,Math.min(...corners.slice(0,4).map((a,i)=>{
        const b=corners[(i+1)%4]!;
        return Math.hypot(b.x-a.x,b.y-a.y)*zoom*.22;
      }))):16;
      corners.forEach((c,i)=>{
        const d=Math.hypot(c.x-p.x,c.y-p.y)*zoom;
        if(d<nearest){nearest=d;handle=i;}
      });
      if(!hit&&handle<0)return false;
    }else{multi=true;handle=-1;}
    contacts.set(id,p);rebase();return true;
  }
  let kind:'move'|'pair'|'resize'|'rotate'='move',raw=initial;
  function move(id:number,p:Point){
    const origin=starts.get(id);
    if(!origin)return;
    contacts.set(id,p);
    if(!moved&&Math.hypot(p.x-origin.x,p.y-origin.y)*zoom<=(multi?10:3))return;
    moved=true;
    const [a,b]=Array.from(starts.values()),[c,d]=Array.from(contacts.values());
    if(!a||!c)return;
    if(b&&d){
      kind='pair';
      const angle=Math.atan2(d.y-c.y,d.x-c.x)-Math.atan2(b.y-a.y,b.x-a.x);
      const ratio=Math.max(.01,Math.min(100,Math.hypot(d.x-c.x,d.y-c.y)/Math.max(.001,Math.hypot(b.x-a.x,b.y-a.y))));
      const x=base.cx+base.dx-(a.x+b.x)/2,y=base.cy+base.dy-(a.y+b.y)/2;
      const u=ratio*Math.cos(angle),v=ratio*Math.sin(angle);
      raw={...base,sx:base.sx*ratio,sy:base.sy*ratio,shear:base.shear*ratio,
        angle:(base.angle+angle*180/Math.PI+900)%360-180,
        dx:(c.x+d.x)/2-base.cx+u*x-v*y,dy:(c.y+d.y)/2-base.cy+v*x+u*y};
    }else if(handle>=0){
      kind=handle===4?'rotate':'resize';
      raw=resize(handle,{x:corners[handle]!.x+c.x-a.x,y:corners[handle]!.y+c.y-a.y});
    }else{
      kind='move';raw={...base,dx:base.dx+c.x-a.x,dy:base.dy+c.y-a.y};
    }
    last=adjust(raw,kind,false);return draw(last,false);
  }
  function end(id:number,cancel:boolean){
    if(!contacts.delete(id))return;
    if(cancel)contacts.clear();
    if(contacts.size){rebase();return;}
    const commit=moved&&!cancel;
    moved=multi=false;handle=-1;base=last=initial;
    if(commit)draw(adjust(raw,kind,true),true);
    else if(cancel)draw(initial,false);
  }
  return {begin,move,end,has:(id:number)=>contacts.has(id),active:()=>!!contacts.size};
}
