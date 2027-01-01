import {hex,type RGB,type ForegroundColor,type ColorSource} from './model';

type Point={x:number;y:number};
/** Sample by travelled distance, independent of pointer event rate. */
export function trailPoints(path:readonly Point[],zoom:number){
 const length=[0];
 for(let i=1;i<path.length;i++){
   const a=path[i-1]!,b=path[i]!;
   length.push(length[i-1]!+Math.hypot(b.x-a.x,b.y-a.y));
 }
 const total=length.at(-1)!;
 if(!path.length)return [];
 if(!total||total*zoom<12)return [path.at(-1)!];
 const intervals=Math.min(11,Math.ceil(total*zoom/36));
 let i=1;
 return Array.from({length:intervals+1},(_,n)=>{
   const offset=n*total/intervals;
   while(i+1<path.length&&length[i]!<offset)i++;
   const a=path[i-1]!,b=path[i]!,t=(offset-length[i-1]!)/(length[i]!-length[i-1]!||1);
   return {x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y)};
 });
}

export function showTrail(foreground:ForegroundColor,colors:readonly RGB[],source:ColorSource|null,gradient:(values:string[])=>void){
 const host=document.getElementById('studioTarget')!;
 document.getElementById('studioTrail')?.remove();
 const strip=document.createElement('div');strip.id='studioTrail';strip.role='group';strip.ariaLabel='拾った配色';
 const add=(name:string,run:()=>void)=>{
   const button=document.createElement('button');button.type='button';button.textContent=name;button.onclick=run;
   strip.append(button);return button;
 };
 colors.forEach(color=>{
   const b=add('',()=>foreground.choose(color,source));b.ariaLabel=b.title=hex(color);
   b.style.setProperty('--sample',hex(color));
 });
 add('配色を保存',()=>{
   const status=document.getElementById('status')!;
   try{foreground.addSwatches(colors);status.textContent='パレットに追加しました。';}
   catch(e){status.textContent=e instanceof Error?e.message:String(e);}
 });
 add('色を流す',()=>gradient(colors.map(hex)));
 add('閉じる',()=>strip.remove());
 host.prepend(strip);host.scrollLeft=0;
}
