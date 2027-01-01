// Distances in CSS pixels, input speed in CSS pixels/ms. Sample once on
// release. The animation itself needs no per-frame JavaScript or style reads.
export function springPath(distance:number,speed=0,firm=false){
  const duration=firm?210:275;
  const zeta=firm ? .91 : .79,omega=(firm?7.8:8)/duration;
  const w=omega*Math.sqrt(1-zeta*zeta),decay=omega*zeta;
  const v=Math.max(-2,Math.min(3,speed/(distance||1)*duration))/duration;
  const samples=Array.from({length:19},(_,i)=>{
    if(i===18)return 1;
    const t=i*duration/18;
    return 1-Math.exp(-decay*t)*(Math.cos(w*t)+(decay-v)/w*Math.sin(w*t));
  });
  return {duration,samples};
}

export function releaseSpeed(){
  let last=0,at=0,speed=0;
  return {
    begin(y:number,time:number){last=y;at=time;speed=0;},
    update(y:number,time:number){
      const dt=time-at;
      if(dt<3)return;
      const next=(y-last)/dt;
      speed=dt>88?0:speed*next<=0?next:.4*speed+.6*next;
      last=y;at=time;
    },
    read(time:number){return time-at>80?0:Math.max(-2.5,Math.min(2.5,speed));}
  };
}
