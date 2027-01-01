type Point={x:number;y:number};
export function heldEllipse(points:readonly Point[],zoom:number):[Point,Point]|null{
  if(points.length<14)return null;
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
  for(const p of points){l=Math.min(l,p.x);r=Math.max(r,p.x);t=Math.min(t,p.y);b=Math.max(b,p.y);}
  const rx=(r-l)/2,ry=(b-t)/2;
  if(Math.min(rx,ry)*zoom<6)return null;
  let error=0,sweep=0,travel=0,last=0;
  for(const [i,p] of points.entries()){
    const x=(p.x-l)/rx-1,y=(p.y-t)/ry-1,a=Math.atan2(y,x),e=Math.abs(Math.hypot(x,y)-1);
    if(e>.23)return null;
    error+=e*e;
    if(i){
      const d=Math.atan2(Math.sin(a-last),Math.cos(a-last));
      if(Math.abs(d)>.85)return null;
      sweep+=d;travel+=Math.abs(d);
    }
    last=a;
  }
  return error/points.length<.008&&Math.abs(sweep)>5.92&&travel<6.85?[{x:l,y:t},{x:r,y:b}]:null;
}
