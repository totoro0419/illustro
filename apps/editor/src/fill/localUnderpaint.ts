import type {LineIndex,Region} from './lineIndex';
import {PATH_MARK} from './extension';

const OWN=1,OTHER=2,STOP=4,PATH=8,PENDING=16;

// First grow into ordinary ink. A recorded path holds both sides back until
// the second pass, exactly like the whole-image assignment. Only membership
// of the tapped island matters, so all other islands share a single label.
function spread(seed:Uint8Array,w:number,queue:Uint32Array){
 const a=seed.slice();
 const prior=(p:number)=>(a[p-1]!&3)||(a[p+1]!&3)||(a[p-w]!&3)||(a[p+w]!&3);
 let paths=false;
 for(let step=0;step<2;step++){
  let head=0,tail=0;
  const add=(p:number)=>{if(!a[p]){a[p]=PENDING;queue[tail++]=p;}};
  for(let p=w;p<a.length-w;p++){
   if(a[p]===PATH){paths=true;if(step)a[p]=0;}
   if(!a[p]&&prior(p))add(p);
  }
  while(head<tail){
   const end=tail;
   for(let i=head;i<end;i++){
    const p=queue[i]!;
    a[p]=prior(p)<<4;
    add(p-1);add(p+1);add(p-w);add(p+w);
   }
   while(head<end)a[queue[head++]!]!>>=4;
  }
  if(!paths)break;
 }
 return a;
}

// Compute bounds on ownership, not a clipped approximation. All seeds of
// the tapped region are inside this box. Ignoring arrivals from outside it
// gives the largest possible share. If that share touches the artificial
// border it could re-enter elsewhere, so defer to the global solver.
// Conversely, immediately seeding the border with rivals gives the smallest
// share. Both waves use the same directional tie break. Adding rival seeds
// cannot enlarge our share in either wave. Keep only an exact agreement.
export function localUnderpaint(index:LineIndex,r:Region,source:Uint8Array){
 const pad=12,x=r.left-pad,y=r.top-pad,w=r.right-x+pad,h=r.bottom-y+pad;
 if(x<0||y<0||x+w>index.width||y+h>index.height||
    w*h>Math.min(262144,index.width*index.height/4))return;
 const seed=new Uint8Array(w*h),queue=new Uint32Array(seed.length);
 const frame=(value:number)=>{
  seed.fill(value,0,w);seed.fill(value,w*(h-1));
  for(let j=1;j<h-1;j++)seed[j*w]=seed[j*w+w-1]=value;
 };
 frame(STOP);
 for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){
  const owner=index.at(x+i,y+j),q=((y+j)*index.width+x+i)*4;
  if(owner)seed[j*w+i]=owner===r?OWN:OTHER;
  else if(source[q]===PATH_MARK&&!source[q+1]&&!source[q+2])seed[j*w+i]=PATH;
 }
 const upper=spread(seed,w,queue);
 for(let j=1;j<h-1;j++)if(upper[j*w+1]===OWN||upper[j*w+w-2]===OWN)return;
 for(let i=1;i<w-1;i++)if(upper[w+i]===OWN||upper[w*(h-2)+i]===OWN)return;
 frame(OTHER);
 const lower=spread(seed,w,queue),out:number[]=[];
 for(let j=1;j<h-1;j++){
  let start=0;
  for(let i=1;i<w;i++){
   const p=j*w+i;
   if(upper[p]===OWN&&seed[p]!==OWN){
    if(lower[p]!==OWN)return;
    if(!start)start=i;
   }else if(start){
    out.push(x+start,y+j,i-start,1,255);
    start=0;
   }
  }
 }
 return Uint32Array.from(out);
}
