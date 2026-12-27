import type {LiquifyStroke,TransformPoint} from '@illustro/core';
import type {MaskStrokePoint} from '../layerMaskEditing';

export const bucketSize=96;
export type Dab={x:number;y:number;dx:number;dy:number;r:number;amount:number;mode:LiquifyStroke['mode']};

export function makeLiquifyStroke(mode:LiquifyStroke['mode'],radius:number,strength:number,points:readonly MaskStrokePoint[]){
  const first=points[0];
  if(!first)return null;
  const samples=[first],spacing=Math.max(2,radius*.24);
  for(let i=1;i<points.length;i++){
    const previous=points[i-1]!,next=points[i]!;
    const count=Math.max(1,Math.ceil(Math.hypot(next.x-previous.x,next.y-previous.y)/spacing));
    for(let j=1;j<=count;j++){
      const t=j/count,last=samples.at(-1)!;
      const sample={x:previous.x+(next.x-previous.x)*t,y:previous.y+(next.y-previous.y)*t,pressure:previous.pressure+(next.pressure-previous.pressure)*t};
      if(j===count&&i===points.length-1||Math.hypot(sample.x-last.x,sample.y-last.y)>=spacing*.8)samples.push(sample);
      if(samples.length>2048)throw Error('一筆が長すぎます。いくつかに分けてください。');
    }
  }
  return {mode,radius,strength,points:samples} satisfies LiquifyStroke;
}

export function liquifyBuckets(strokes:readonly LiquifyStroke[],capacity=2_000_000,bands?:Map<number,Dab[]>,
  guardBands?:Map<number,Dab[]>){
  const cells=new Map<string,Dab[]>(),protection=new Map<string,Dab[]>();
  const bounds={left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity};
  let cellsUsed=0;
  for(const stroke of strokes){
    for(let i=0;i<stroke.points.length;i++){
      const p=stroke.points[i]!,previous=stroke.points[i-1]??p;
      const r=stroke.radius*Math.max(.2,Math.sqrt(p.pressure)),dx=p.x-previous.x,dy=p.y-previous.y;
      bounds.left=Math.min(bounds.left,p.x-r);bounds.top=Math.min(bounds.top,p.y-r);
      bounds.right=Math.max(bounds.right,p.x+r);bounds.bottom=Math.max(bounds.bottom,p.y+r);
      const scale=Math.min(1,r*.25/Math.max(1,Math.hypot(dx,dy)));
      const dab={x:p.x,y:p.y,dx:dx*scale,dy:dy*scale,r,amount:stroke.strength*p.pressure,mode:stroke.mode};
      const map=stroke.mode==='protect'||stroke.mode==='unprotect'?protection:cells;
      const rows=map===cells?bands:guardBands;
      for(let y=Math.floor((p.y-r)/bucketSize);y<=Math.floor((p.y+r)/bucketSize);y++){
        if(rows){
          const row=rows.get(y);
          if(row)row.push(dab);else rows.set(y,[dab]);
        }
        for(let x=Math.floor((p.x-r)/bucketSize);x<=Math.floor((p.x+r)/bucketSize);x++){
          if(++cellsUsed>capacity)return null;
          const id=x+','+y,list=map.get(id);
          if(list)list.push(dab);else map.set(id,[dab]);
        }
      }
    }
  }
  return {cells,protection,bounds,cellsUsed};
}

export function liquifyMapping(strokes:readonly LiquifyStroke[]){
  const bands=new Map<number,Dab[]>(),guardBands=new Map<number,Dab[]>();
  const grid=liquifyBuckets(strokes,undefined,bands,guardBands);
  if(!grid)throw Error('ブラシの範囲や筆数が大きすぎます。半径を下げるか適用してから続けてください。');
  const {cells,protection,bounds}=grid;
  // Sequential samples usually stay in one cell. A protection probe can
  // jump to a different cell, so it must have an independent cursor.
  function cursor(table:Map<string,Dab[]>){
    let col=NaN,row=NaN,list:Dab[]|undefined;
    return (x:number,y:number)=>{
      const cx=Math.floor(x/bucketSize),cy=Math.floor(y/bucketSize);
      if(cx!==col||cy!==row){col=cx;row=cy;list=table.get(cx+','+cy);}
      return list;
    };
  }
  const strokesAt=cursor(cells),guardsAt=cursor(protection);
  const intensity=(dab:Dab,x:number,y:number)=>{
    const q=((x-dab.x)**2+(y-dab.y)**2)/(dab.r*dab.r);
    return q<1?(1-q)**2*dab.amount:0;
  };
  const coverage=(x:number,y:number)=>{
    if(!protection.size)return 0;
    const guards=guardsAt(x,y);
    if(!guards)return 0;
    let value=0;
    for(const dab of guards){
      const a=intensity(dab,x,y);
      if(dab.mode==='protect')value=Math.max(value,a);
      else value*=1-a;
    }
    return value;
  };
  const inverse=(x:number,y:number):TransformPoint=>{
    const list=strokesAt(x,y);
    if(!list)return {x,y};
    const protectedAt=coverage(x,y);
    if(protectedAt>=.999)return {x,y};
    let offsetX=0,offsetY=0;
    for(const dab of list){
      const amount=intensity(dab,x,y);
      if(!amount)continue;
      const dx=x-dab.x,dy=y-dab.y;
      if(dab.mode==='restore'){offsetX*=1-amount;offsetY*=1-amount;continue;}
      if(dab.mode==='push'){offsetX-=dab.dx*amount;offsetY-=dab.dy*amount;continue;}
      if(dab.mode==='twist'){offsetX-=dy*amount*.18;offsetY+=dx*amount*.18;continue;}
      const scale=amount*(dab.mode==='expand'?-.18:.18);
      offsetX+=dx*scale;offsetY+=dy*scale;
    }
    const available=protection.size?1-Math.max(protectedAt,coverage(x+offsetX,y+offsetY)):1;
    return {x:x+available*offsetX,y:y+available*offsetY};
  };
  const forward=(x:number,y:number):TransformPoint|null=>{
    let px=x,py=y;
    for(let step=0;step<16;step++){
      const point=inverse(px,py),ex=point.x-x,ey=point.y-y;
      if(Math.hypot(ex,ey)<.035)return {x:px,y:py};
      const across=inverse(px+.25,py),down=inverse(px,py+.25);
      const xx=(across.x-point.x)*4,xy=(down.x-point.x)*4;
      const yx=(across.y-point.y)*4,yy=(down.y-point.y)*4;
      const determinant=xx*yy-xy*yx;
      if(determinant<.08)return null;
      const dx=(ex*yy-ey*xy)/determinant,dy=(ey*xx-ex*yx)/determinant;
      const scale=Math.min(1,24/Math.max(1,Math.hypot(dx,dy)));
      px-=dx*scale;py-=dy*scale;
    }
    return null;
  };
  // Raster traversal is dab-major within each scanline. Compute the vertical
  // part once, visit only the dab's horizontal reach, and accumulate into
  // doubles in exactly the point sampler's stroke order. Protection still
  // sees both endpoints of the finished displacement.
  function rows(width:number,sx:number){
    const xx=new Float64Array(width),yy=new Float64Array(width);
    const guards=protection.size?new Float64Array(width):null;
    const fill=(y:number,start=0,end=width)=>{
      xx.fill(0,start,end);yy.fill(0,start,end);
      const bucket=Math.floor(y/bucketSize);
      for(const dab of bands.get(bucket)??[]){
        const {x,r,mode,amount,dx,dy}=dab;
        if(mode==='push'&&!dx&&!dy)continue;
        const v=y-dab.y,r2=r*r,v2=v*v;
        if(v2>=r2)continue;
        const from=Math.max(start,Math.floor((x-r)/sx-.5));
        const to=Math.min(end,Math.ceil((x+r)/sx+.5));
        for(let i=from;i<to;i++){
          const u=(i+.5)*sx-x,q=(u*u+v2)/r2;
          if(q>=1)continue;
          const a=(1-q)**2*amount;
          if(mode==='push'){
            xx[i]=xx[i]!-dx*a;yy[i]=yy[i]!-dy*a;
          }else if(mode==='restore'){
            xx[i]=xx[i]!*(1-a);yy[i]=yy[i]!*(1-a);
          }else if(mode==='twist'){
            xx[i]=xx[i]!-v*a*.18;yy[i]=yy[i]!+u*a*.18;
          }else{
            const k=a*(mode==='expand'?-.18:.18);
            xx[i]=xx[i]!+u*k;yy[i]=yy[i]!+v*k;
          }
        }
      }
      // The undisplaced endpoint is on this scanline for every pixel.
      // Apply guards in stroke order once across their horizontal spans.
      // The displaced endpoint may cross a cell and still uses coverage().
      if(guards){
        guards.fill(0,start,end);
        for(const dab of guardBands.get(bucket)??[]){
          const {x,r,mode,amount}=dab;
          const r2=r*r,v2=(y-dab.y)**2;
          if(v2>=r2)continue;
          const from=Math.max(start,Math.floor((x-r)/sx-.5));
          const to=Math.min(end,Math.ceil((x+r)/sx+.5));
          for(let i=from;i<to;i++){
            const u=(i+.5)*sx-x,q=(u*u+v2)/r2;
            if(q>=1)continue;
            const a=(1-q)**2*amount;
            guards[i]=mode==='protect'?Math.max(guards[i]!,a):guards[i]!*(1-a);
          }
        }
      }
      for(let i=start;i<end;i++){
        const x=(i+.5)*sx,du=xx[i]!,dv=yy[i]!;
        if(guards&&(du||dv)){
          const guard=guards[i]!;
          const k=guard>=.999?0:1-Math.max(guard,coverage(x+du,y+dv));
          xx[i]=x+k*du;yy[i]=y+k*dv;
        }else{xx[i]=x+du;yy[i]=y+dv;}
      }
    };
    return {xx,yy,fill};
  }
  return {inverse,forward,coverage,bounds,rows};
}
