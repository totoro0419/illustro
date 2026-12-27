export const tipGestures=(g,progress,white='#fff')=>{
  // Anchor the arrow at the hotspot so clicking never moves the target.
  const arrow=new Path2D('M0 0 L4 43 L14 33 L23 52 L33 47 L23 29 L38 28 Z');
  function pointer(x,y,press,alpha=1){
    if(alpha<=0)return;
    g.save();
    g.translate(x,y);
    const scale=1-.32*press;
    g.scale(scale,scale);
    g.globalAlpha=alpha;
    g.lineJoin='round';
    g.lineWidth=4;
    g.strokeStyle=white;
    g.fillStyle='#222536';
    g.shadowColor='#12142860';
    g.shadowOffsetY=2;
    g.shadowBlur=4;
    g.stroke(arrow);
    g.shadowColor='transparent';
    g.fill(arrow);
    g.restore();
  }
  // Each gesture contains a press time, a release time and a fixed point
  // or a path parameterized over just the interval of contact.
  function gestures(t,actions,travel=Infinity){
    if(!actions.length)return;
    let prev;
    for(const [down,up,path] of actions){
      const at=u=>typeof path==='function'?path(u):path;
      if(t<down){
        const [x,y]=at(0);
        if(!prev){
          pointer(x,y,0,progress(t,down-.26,.13));
        }else{
          const [last,px,py]=prev;
          const u=progress(t,last+.11,Math.max(.01,Math.min(travel,down-last-.18)));
          const arc=Math.min(24,Math.hypot(x-px,y-py)*.07);
          pointer(px+(x-px)*u,py+(y-py)*u-arc*Math.sin(u*Math.PI),1-progress(t,last,.11));
        }
        return;
      }
      if(t<up){
        pointer(...at(progress(t,down,up-down)),progress(t,down,.09));
        return;
      }
      prev=[up,...at(1)];
    }
    const [up,x,y]=prev;
    pointer(x,y,1-progress(t,up,.12),1-progress(t,up+.18,.13));
  }
  return gestures;
};
