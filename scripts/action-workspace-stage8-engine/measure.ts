// Copy to apps/editor/src/measure.test.ts in a disposable build, run with vitest.
import {it} from 'vitest';
import {rasterizeSelection} from './selection/mask';
import {fillMask,fillBoundaries} from './fill/pixels';
import {applyRasterEffects} from './effects/rasterFilters';
import {newEffect} from './effects/rasterSettings';
import {compositeLayer} from './export/basicExport';
it('pixel kernels',()=>{
 for(const n of [512,4000]){
  const src=new Uint8Array(n*n*4),d=new Uint8ClampedArray(src.length);
  const points=Array.from({length:32},(_,i)=>({x:n*(.5+.4*Math.cos(i*Math.PI/16)),y:n*(.5+.4*Math.sin(i*Math.PI/16))}));
  for(let y=n/4;y<=3*n/4;y++)for(let x=n/4;x<=3*n/4;x++)if(x===n/4||x===3*n/4||y===n/4||y===3*n/4)src[(y*n+x)*4+3]=255;
  const opts={method:'color',tolerance:5,gap:0,opacity:100,color:'#ffaa00',erase:false,contiguous:true,closedOnly:true} as const;
  const walls=fillBoundaries(src,n,n,5,0).walls;
  for(const [name,f] of Object.entries({
    boundary:()=>fillBoundaries(src,n,n,5,0).walls,
    reuse:()=>walls,
    tap:()=>fillMask(src,n,n,opts,[{x:n/2,y:n/2}],null,null).alpha,
    lasso:()=>rasterizeSelection({type:'lasso',points},n,n).alpha,
    gaussian:()=>applyRasterEffects(src,n,n,[newEffect('gaussian')],null),
    box:()=>applyRasterEffects(src,n,n,[newEffect('box')],null),
    opaque:()=>{compositeLayer(d,src);return d}
  })){
    if(name==='opaque')src.fill(255);
    const times=[],hashes=[];
    for(let j=0;j<3;j++){
      const t=performance.now(),out=f();times.push(+(performance.now()-t).toFixed(3));
      let hash=1;for(let k=0;k<out.length;k++)hash=Math.imul(hash^out[k]!,16777619);hashes.push(hash);
    }
    process.stdout.write('\nMEASURE'+JSON.stringify({n,name,times,hashes}));
  }
 }
},240000);
