// Run with Node 24 from the repository root. These are single-layer kernel
// timings. UI/worker startup, presentation and history are separate costs.
import {execFileSync} from 'node:child_process';
import {relative} from 'node:path';
import assert from 'node:assert/strict';
import {createServer} from 'vite';

const baseline='dcdcc96bfa3cd03ebbbabb6aec72484aa5c71e12';
const vite=await createServer({configFile:false,appType:'custom',
  server:{middlewareMode:true,watch:null,hmr:false},optimizeDeps:{noDiscovery:true},
  plugins:[{name:'before-editing',enforce:'pre',load(id){
    if(!id.endsWith('?before'))return;
    const file=relative(process.cwd(),id.slice(0,-7)).replaceAll('\\','/');
    return execFileSync('git',['show',baseline+':'+file],{encoding:'utf8'});
  }}]});
async function load(name){
  const url='/apps/editor/src/'+name+'.ts';
  return [await vite.ssrLoadModule(url+'?before'),await vite.ssrLoadModule(url)];
}
const [selection,transform]=await Promise.all([load('selection/mask'),load('transform/geometry')]).finally(()=>vite.close());

function compare(name,run){
  const time=[[],[]],cpu=[[],[]];
  function measure(i,warm){
    const used=process.cpuUsage(),start=performance.now(),output=run(i);
    const elapsed=performance.now()-start,usage=process.cpuUsage(used);
    if(!warm){
      time[i].push(Number(elapsed.toFixed(2)));
      cpu[i].push(Number(((usage.system+usage.user)/1000).toFixed(2)));
    }
    return Buffer.from(output.buffer,output.byteOffset,output.byteLength);
  }
  for(let i=0;i<6;i++){
    const first=i%2;
    assert(measure(first,!i).equals(measure(1-first,!i)),name+' differs');
  }
  const sorted=data=>data.map(a=>a.sort((a,b)=>a-b));
  console.log(JSON.stringify({name,equal:true,elapsedMs:sorted(time),cpuMs:sorted(cpu)}));
}
for(const size of [1200,4000]){
  const points=Array.from({length:4096},(_,i)=>{
    const t=2*Math.PI*i/4096,r=size*(.39+.08*Math.sin(11*t));
    return {x:size/2+Math.cos(t)*r,y:size/2+Math.sin(t)*r};
  });
  const lasso=i=>selection[i].rasterizeSelection({type:'lasso',points},size,size);
  compare('lasso '+size,i=>lasso(i).alpha);
  const mask=lasso(1),source=new Uint8Array(size*size*4);
  const pose={...transform[0].initialTransform,dx:27,dy:-13,cx:size/2,cy:size/2};
  const move=i=>transform[i].transformRaster(source,size,size,pose,mask);
  function fill(){
    for(let i=0;i<source.length;i++)source[i]=i*31%256;
  }
  fill();
  compare('mixed '+size,move);
  for(let i=3;i<source.length;i+=4)source[i]=255;
  compare('opaque '+size,move);
  source.fill(0);
  const first=y=>size*y+size/2-50;
  for(let y=0;y<size;y++)source.fill(254,4*first(y),4*(first(y)+100));
  compare('sparse '+size,move);
  fill();
  mask.alpha.fill(0);
  for(let y=size/2-50;y<size/2+50;y++)mask.alpha.fill(255,first(y),first(y)+100);
  compare('small area '+size,move);
}
