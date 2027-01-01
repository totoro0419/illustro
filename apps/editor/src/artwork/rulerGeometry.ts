import type {ArtworkGuide as Guide,GuidePoint as Point} from '@illustro/core';

const rad=Math.PI/180;
export function family(k:Guide['kind']){
  return k==='parallel'?'straight':k==='circle'?'ellipse':k==='isometric'?'grid':k;
}
export function axes(g:Guide){
  const a=g.angle*rad;
  if(g.kind==='isometric')return [a,a+(g.gridAngle??60)*rad,a-(g.gridAngle??60)*rad];
  return g.kind==='grid'?[a,a+(g.gridAngle??90)*rad]:[a];
}
export function handles(g:Guide,scale:number){
  const k=family(g.kind),a=g.angle*rad;
  const at=(angle:number,d:number)=>({x:g.origin.x+Math.cos(angle)*d,y:g.origin.y+Math.sin(angle)*d});
  if(k.startsWith('perspective'))return [g.origin,...g.vanishing].slice(0,k==='perspective'?1:k==='perspective2'?2:3);
  if(k==='ellipse')return [g.origin,at(a,g.rx),at(a+Math.PI/2,g.kind==='circle'?g.rx:g.ry),at(a-Math.PI/2,(g.kind==='circle'?g.rx:g.ry)+34/scale)];
  const points=[g.origin,at(a,96/scale)];
  if(k==='grid')points.push(at(axes(g)[1]!,96/scale));
  return points;
}

// Measure every update from pointer-down, including the initial grab offset.
export function dragRuler(g:Guide,index:number,start:Point,scale:number){
  const h=handles(g,scale)[index]!,k=family(g.kind);
  let latch:number|undefined;
  function magnet(value:number,targets:number[],enter:number,leave:number){
    if(latch!==undefined&&Math.abs(value-latch)<=leave)return latch;
    latch=targets.find(t=>Math.abs(value-t)<=enter);
    return latch??value;
  }
  return (p:Point)=>{
    const point={x:h.x+(p.x-start.x),y:h.y+(p.y-start.y)};
    const dx=point.x-g.origin.x,dy=point.y-g.origin.y;
    const raw=Math.atan2(dy,dx)/rad;
    let next:Guide=g;
    if(index===0)next={...g,origin:point};
    else if(k.startsWith('perspective'))next={...g,vanishing:g.vanishing.map((v,i)=>i===index-1?point:v)};
    else if(k==='ellipse'&&index!==3){
      const a=(g.angle+(index===2?90:0))*rad;
      const size=Math.min(8192,Math.max(1,dx*Math.cos(a)+dy*Math.sin(a)));
      const other=index===2||g.kind==='circle'?g.rx:g.ry;
      const tolerance=Math.max(3/scale,Math.min(10/scale,other*.045));
      const value=magnet(size,[other],tolerance,tolerance*1.9);
      next={...g,kind:'ellipse',rx:index===1?value:other,ry:index===2?value:other};
    }else if(k==='grid'&&index===2){
      const delta=((raw-g.angle+900)%360)-180;
      const angle=magnet(delta,[-120,-90,-60,60,90,120],4,8);
      next={...g,gridAngle:angle,kind:Math.abs(angle)===60||Math.abs(angle)===120?'isometric':'grid'};
    }else{
      const value=raw+(index===3?90:0),step=k==='grid'?30:45;
      next={...g,angle:magnet(value,[Math.round(value/step)*step],4,8)};
    }
    return {next,snapped:latch!==undefined};
  };
}
