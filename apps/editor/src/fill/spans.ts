// Iterative four-connected fill. The stack contains one seed per adjacent
// run, never a width*height queue. write must make hit false.
export function spans(w:number,h:number,seed:number,hit:(p:number)=>boolean,write:(p:number)=>void){
  const todo=[seed];
  let outside=false;
  while(todo.length){
    let p=todo.pop()!;
    if(!hit(p))continue;
    const start=p-p%w,end=start+w;
    while(p>start&&hit(p-1))p--;
    if(p===start||!start||end===w*h)outside=true;
    let above=false,below=false;
    while(p<end&&hit(p)){
      write(p);
      const up=start>0&&hit(p-w),down=end<w*h&&hit(p+w);
      if(up&&!above)todo.push(p-w);
      if(down&&!below)todo.push(p+w);
      above=up;below=down;p++;
    }
    if(p===end)outside=true;
  }
  return outside;
}
