// Run this unchanged on both revisions with FILL_CONTOURS_LOG=/tmp/contours.json.
// Source and output masks are saved only for the representative cases.
import {writeFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {LineIndex,PATH_MARK} from '../../apps/editor/src/fill/lineIndex';
import {coverage,expandMask} from '../../apps/editor/src/fill/coverage';
import {buildRegions,type FillSettings} from '../../apps/editor/src/fill/pixels';

const width=144,staggered=process.env.FILL_STAGGERED==='1';
type Pair=[number,number];
const options:FillSettings={method:'line',gap:8,tolerance:15,autoGap:true,underpaint:true,
 opacity:1,color:'#228f90',closedOnly:false,contiguous:true,erase:false};
function reference(size:number,angle:number,radius:number,tracked:boolean){
 const data=new Uint8Array(size*size*4),co=Math.cos(angle*Math.PI/180),si=Math.sin(angle*Math.PI/180);
 const turn=([x,y]:Pair):Pair=>[Math.round(size/2+x*co-y*si),Math.round(size/2+x*si+y*co)];
 // Sweep an integer brush down the segment. Retain the same centre samples
 // as a second source for the path-aware tests.
 const lines=(...path:Pair[])=>{
  const nodes=path.map(turn);
  for(let i=1;i<nodes.length;i++){
   const [x,y]=nodes[i-1]!,[X,Y]=nodes[i]!,n=Math.max(1,Math.abs(X-x),Math.abs(Y-y));
   for(let j=0;j<=n;j++){
    const u=Math.round(x+(X-x)*j/n),v=Math.round(y+(Y-y)*j/n);
    for(let b=-radius;b<=radius;b++)for(let a=-radius;a<=radius;a++)if(a*a+b*b<=radius*radius)
     data[4*((v+b)*size+u+a)+3]=255;
    if(tracked)data[4*(v*size+u)]=PATH_MARK;
   }
  }
 };
 return {data,lines};
}
type Pattern='straight'|'two'|'hair'|'corner'|'offset'|'tee'|'parallel'|'wide';
function fixture(pattern:Pattern,angle:number,radius:number,tracked:boolean){
 const {data,lines}=reference(width,angle,radius,tracked);
 const d=radius+(staggered?2+(angle+radius)%3:3);
 switch(pattern){
  case 'straight':case 'wide':{
   const g=pattern==='wide'?radius+11:d;
   lines([g,-36],[40,-36],[40,36],[-40,36],[-40,-36],[-g,-36]);break;
  }
  case 'two':
   lines([d,-36],[40,-36],[40,36],[d,36]);lines([-d,36],[-40,36],[-40,-36],[-d,-36]);break;
  case 'hair':lines([-d,28],[-35,-42],[35,-42],[d,28]);break;
  case 'corner':lines([40-d,-36],[-40,-36],[-40,36],[40,36],[40,-36+d]);break;
  case 'offset':lines([40,-36],[-40,-36],[-40,36],[40,36],[40,-36+2*d]);break;
  case 'tee':lines([40,-36+2*d],[40,36],[-40,36],[-40,-36],[54,-36]);break;
  case 'parallel':lines([-d,38],[-d,-38],[d,-38],[d,38]);break;
 }
 return data;
}
it.skipIf(!process.env.FILL_CONTOURS_LOG)('compares angled brush contours and intentional openings',()=>{
 const stats:Record<string,Record<string,number>>={},samples:unknown[]=[];
 const patterns:Pattern[]=['straight','two','hair','corner','offset','tee','parallel','wide'];
 for(const pattern of patterns)for(const tracked of [true,false]){
  const key=pattern+'_'+(tracked?'centres':'pixels'),failures:string[]=[];
  const entry=stats[key]={correct:0,total:0};
  for(const radius of staggered?[0,1,2,4]:[0,1,3])for(let angle=staggered?7:0;angle<360;angle+=staggered?23:15){
   const data=fixture(pattern,angle,radius,tracked);
   const index=new LineIndex(width,width);index.update(data,15,8,undefined,undefined,true);
   const p={x:width/2,y:width/2},centre=index.at(p.x,p.y);
   const expected=pattern==='parallel'||pattern==='wide';
   const isCorrect=centre?.outside===expected;
   if(isCorrect)entry.correct++;else failures.push(radius+'/'+angle);
   entry.total++;
   if(!centre||[0,15,45,60,90,135,165,195,270].includes(angle)){
    if(!centre){
     // A false bridge may cover the tap itself. Count it as a failure.
     expect(buildRegions(data,width,width,15,0,[]).labels[p.y*width+p.x]).toBeGreaterThan(0);
     continue;
    }
    const graph=buildRegions(data,width,width,15,8,[],false,true);
    expect(graph.labels[p.y*width+p.x]).toBe(centre.id);
    const mask=expandMask(coverage(index,index.select(options,[p]),options,null,null),width,width);
    samples.push({key,radius,angle,expected,actual:centre.outside,
     ink:Buffer.from(data.filter((_,i)=>i%4===3)).toString('base64'),
     mask:Buffer.from(mask.alpha).toString('base64')});
   }
  }
  console.log(key,entry,failures.slice(0,16).join(' '));
 }
 writeFileSync(process.env.FILL_CONTOURS_LOG!,JSON.stringify({stats,width,samples}));
},90000);

it.skipIf(!process.env.FILL_GRID_LOG)('profiles automatic closure, ownership and reuse on a line grid',()=>{
 const log=[];
 for(const size of [1200,4000]){
  const source=new Uint8Array(size*size*4);
  for(let a=72;a<size-50;a+=138)for(let b=46;b<size-46;b++)for(let n=-3;n<=3;n++){
   for(const p of [a+n+size*b,b+size*(a+n)]){
    source[4*p+3]=255;
    if(n===0)source[4*p]=PATH_MARK;
   }
  }
  const s={...options,gap:Math.min(20,Math.max(8,Math.round(size/160)))};
  for(let round=1;round<=3;round++){
   const index=new LineIndex(size,size);
   const t=performance.now();
   index.update(source,15,s.gap,undefined,undefined,true);
   const b=performance.now();
   const paint=(x:number,y:number)=>coverage(index,index.select(s,[{x,y}]),s,null,null);
   const runs=paint(150,150);
   const e=performance.now();
   for(let k=1;k<=30;k++)paint(150+(k%6)*138,150+Math.floor(k/6)*138);
   const end=performance.now();
   const output=expandMask(runs,size,size).alpha;
   expect(output[150+150*size]).toBe(255);
   expect(output[220+150*size]).toBe(0);
   expect(output.reduce((a,b)=>a+b,0)/255).toBe(138*138);
   log.push({size,round,classification:b-t,ownership:e-b,reuse30:end-e,area:output.reduce((a,b)=>a+b,0)/255});
  }
 }
 writeFileSync(process.env.FILL_GRID_LOG!,JSON.stringify(log));
},120000);
