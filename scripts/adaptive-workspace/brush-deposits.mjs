// Run from the new source tree. Pass the output directory and a second,
// unchanged checkout for a paired CPU measurement and visual comparison.
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer} from 'vite';
import {createCanvas,ImageData} from '@napi-rs/canvas';

const dir=resolve(process.argv[2]??'test-results/brush-quality');
await mkdir(dir,{recursive:true});
const trees=process.argv[3]?[resolve(process.argv[3]),process.cwd()]:[process.cwd()];
const versions=[];
for(const root of trees){
  const vite=await createServer({root,configFile:false,appType:'custom',server:{middlewareMode:true,watch:null,hmr:false},optimizeDeps:{noDiscovery:true}});
  const [{wetPresets},{paintWet}]=await Promise.all(['presets','paint'].map(
    name=>vite.ssrLoadModule('/apps/editor/src/wet/'+name+'.ts'))).finally(()=>vite.close());
  versions.push({wetPresets,paintWet});
}
const frame={x:0,y:0,width:736,height:128};
const stripe=x=>x>=240&&x<245?[23,83,180,255]:[0,0,0,0];
const solid=x=>x<312?[237,81,74,255]:[41,106,214,255];
const mirror=x=>x<305||x>430?[231,33,14,255]:[53,85,219,255];
const line=Array.from({length:81},(_,i)=>({x:48+i*8,y:64,t:i*9,pressure:1}));
const reverse=line.map(p=>({...p,x:frame.width-p.x}));
function job({wetPresets,paintWet},preset,points,fill,size,overrides={}){
  const pixels=new Uint8ClampedArray(frame.width*frame.height*4);
  if(fill)for(let y=0;y<frame.height;y++)for(let x=0;x<frame.width;x++)pixels.set(fill(x,y),(y*frame.width+x)*4);
  const settings={...wetPresets[preset-1].settings,color:[238,193,54],size,...overrides};
  const request={settings,points,destination:{pixels,area:frame},reference:null,alphaLocked:false,selection:null,offset:{x:0,y:0}};
  return ()=>paintWet(request).pixels;
}
const bench=[];
for(const [id,size] of [[1,28],[1,80],[4,80],[8,36],[13,24],[14,28],[21,20],[24,26],[24,80],[25,32],[28,25]]){
  for(const fill of (id===1?[null,solid]:[solid])){
    const run=versions.map(v=>job(v,id,line,fill,size)),samples=run.map(()=>[]);
    for(let i=0;i<16;i++)for(let j=0;j<run.length;j++){
      const order=(i+j)%run.length,t0=performance.now();
      run[order]();
      if(i>=5)samples[order].push(performance.now()-t0);
    }
    bench.push({id,size,source:fill?'solid':'empty',measurements:samples.map(values=>{
      values.sort((a,b)=>a-b);
      return {median:+values[5].toFixed(2),max:+values.at(-1).toFixed(2)};
    })});
  }
}
function symmetry(left,right){
  let count=0,max=0;
  for(let y=0;y<frame.height;y++)for(let x=0;x<frame.width;x++)for(let c=0;c<4;c++){
    const a=left[(y*frame.width+x)*4+c],b=right[(y*frame.width+frame.width-1-x)*4+c];
    if(a!==b){count++;max=Math.max(Math.abs(a-b),max);}
  }
  return {count,max};
}
const rows=[
  ['境界ぼかし　96 px','細い線を横切る',24,line,stripe,96],
  ['にじみ水彩　96 px','顔料を加えずぼかす',4,line,stripe,96,{pigment:0,edge:0}],
  ['粒状水彩　86 px','紙目を大きく設定',8,line,null,86,{paperScale:8,color:[40,91,133]}],
  ['パステル　86 px','紙目を大きく設定',28,line,null,86,{paperScale:8}],
  ['水彩境界　30 px','絵の具の持ちを 0 に設定',5,line,null,30,{load:0,color:[22,61,94]}],
  ['油彩筆　28 px','顔料も下色の拾いも 0',14,line,x=>x<96?[60,90,180,255]:[0,0,0,0],28,{pigment:0,pigmentInput:0,pickup:0}],
];
const c=createCanvas(256+versions.length*752,124+rows.length*144),g=c.getContext('2d');
function text(value,x,y,sz=16,color='#536373',bold=false){
  g.fillStyle=color;g.font=(bold?'bold ':'')+sz+'px "Noto Sans CJK JP",sans-serif';g.fillText(value,x,y);
}
g.fillStyle='#edf0f2';g.fillRect(0,0,c.width,c.height);
text('ILLUSTRO    /    WET MEDIA',22,43,25,'#1a3853',true);
text('同じ入力・設定で描画　　全ての筆跡は左から右へ 640 px',22,76,17);
const metrics=[];
for(const [j,v] of versions.entries()){
  const x=240+752*j;
  text(j?'改修後':versions.length===1?'現在の版':'改修前',x,109,18,'#1a3853',true);
  const rendered=rows.map(([title,detail,...args],i)=>{
    const pixels=job(v,...args)(),y=120+i*144;
    if(!j){text(title,22,y+55,17,'#1a3853',true);text(detail,22,y+84,15);}
    const patch=createCanvas(frame.width,frame.height);
    patch.getContext('2d').putImageData(new ImageData(pixels,frame.width,frame.height),0,0);
    g.fillStyle='#fff';g.fillRect(x,y,frame.width,frame.height);
    if(i<=1){
      // Magnify exactly the same 184 × 32 pixel detail in both versions.
      g.imageSmoothingEnabled=false;g.drawImage(patch,150,48,184,32,x,y,frame.width,frame.height);
      if(!j)text('中央付近を 4 倍に拡大',22,y+111,13);
    }else g.drawImage(patch,x,y);
    return pixels;
  });
  const drag=[21,22,23].map(id=>({id,...symmetry(job(v,id,line,mirror,32)(),job(v,id,reverse,mirror,32)())}));
  const profile=Array.from({length:61},(_,i)=>rendered[0][(64*frame.width+212+i)*4+3]);
  const border=job(v,24,[{x:0,y:0}],solid,96)()[3];
  const peaks=[4,5].map(i=>Math.max(...Array.from({length:frame.height},(_,y)=>rendered[i][(y*frame.width+655)*4+3])));
  metrics.push({drag,profile,border,peaks});
}
await writeFile(resolve(dir,'deposits.png'),c.toBuffer('image/png'));
await writeFile(resolve(dir,'deposits.json'),JSON.stringify({bench,metrics},null,2)+'\n');
console.log(JSON.stringify({bench,metrics}));
