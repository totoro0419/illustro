import type {Point} from '../transform/geometry';
// Four-connected scanline flood. Each job is the interval in the next row
// that may still be reachable. A newly filled run only needs to look back
// where it extends beyond the parent run. Each accepted pixel is classified
// exactly once, and write sees the weight from the immediately preceding hit.
export function spans(w:number,h:number,seed:number,hit:(p:number)=>boolean,write:(p:number)=>void,
  run?:(left:number,end:number)=>void,extend?:(start:number,stop:number)=>number){
  const todo=[seed,seed+1,0],length=w*h;
  let outside=false;
  while(todo.length){
    const direction=todo.pop()!,end=todo.pop()!,left=todo.pop()!;
    const row=left-left%w,stop=row+w;
    for(let p=left;p<end;){
      if(!hit(p)){p++;continue;}
      write(p);
      let a=p++;
      while(a>row&&hit(a-1))write(--a);
      if(extend&&p+8<=stop)p=extend(p,stop);
      while(p<stop&&hit(p))write(p++);
      if(a===row||p===stop||!row||stop===length)outside=true;
      run?.(a,p);
      if(!direction){
        if(row)todo.push(a-w,p-w,-w);
        if(stop<length)todo.push(a+w,p+w,w);
        continue;
      }
      if(row+direction>=0&&row+direction<length)todo.push(a+direction,p+direction,direction);
      if(row-direction>=0&&row-direction<length){
        if(a<left)todo.push(a-direction,left-direction,-direction);
        if(p>end)todo.push(end-direction,p-direction,-direction);
      }
      p++; // The pixel immediately following the run already failed hit.
    }
  }
  return outside;
}

export function* sampledPath(points:readonly Point[],from=0){
  for(let i=from;i<points.length;i++){
    const a=points[Math.max(0,i-1)]!,b=points[i]!;
    const steps=Math.max(1,Math.ceil(Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))*2));
    for(let j=1;j<=steps;j++)yield {x:a.x+(b.x-a.x)*j/steps,y:a.y+(b.y-a.y)*j/steps};
  }
}
