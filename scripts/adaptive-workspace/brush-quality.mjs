// After building @illustro/brush-rt, run from the repository root, passing a clean output folder.
// This is an engine comparison, not an automation of the editor or a device latency measurement.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer} from 'vite';
import {createCanvas,ImageData} from '@napi-rs/canvas';
import {referenceBrushes,CanonicalBuilder,cpuReference,validateRecord} from '@illustro/brush-rt';

const dir=resolve(process.argv[2]??'test-results/brush-quality');
await mkdir(dir,{recursive:true});
const vite=await createServer({configFile:false,appType:'custom',server:{middlewareMode:true,watch:null,hmr:false},optimizeDeps:{noDiscovery:true}});
const read=name=>vite.ssrLoadModule('/apps/editor/src/'+name+'.ts');
const [{standardBrushes},{wetPresets},{paintWet},{WetPath},{WetRaster},{studioCategory,groups}]=await Promise.all(
  ['brushStarterPresets','wet/presets','wet/paint','wet/dynamics','wet/raster','brushCatalog'].map(read)).finally(()=>vite.close());
const catalog=[...standardBrushes(referenceBrushes),...wetPresets].sort((a,b)=>groups.indexOf(studioCategory(a))-groups.indexOf(studioCategory(b)));
assert.equal(new Set(catalog.map(p=>p.id)).size,150);
const ink=[22,61,94];
const area={x:0,y:0,width:656,height:80};
const {width,height}=area;
const path=(n,xy,ms=9,p=()=>1)=>Array.from({length:n+1},(_,i)=>{
  const t=i/n,[x,y]=xy(t);
  return {x,y,t:i*ms,pressure:p(t),pointerType:'pen'};
});
const arc=t=>Math.sin(Math.PI*t);
const samples=[
  [path(1,()=>[21,40]).slice(0,1)],
  [path(21,t=>[50+t*91,40],18,t=>.08+.89*arc(t))],
  [path(19,t=>[169+110*t,40-20*Math.sin(t*2*Math.PI)],3,t=>.4+.6*arc(t))],
  [path(48,t=>[328+22*Math.cos(t*Math.PI*2),40+22*Math.sin(t*Math.PI*2)])],
  [path(24,t=>[381+114*Math.min(t,1-t),21+38*t],4)],
  [path(20,t=>[468+64*t,65-50*arc(t)]),5],
  [path(22,t=>[561+72*t,24+32*t]),32],
  [path(22,t=>[561+72*t,56-32*t]),32],
];
const context={forceFadeGeometry:'adaptive-v1',studioInput:true,freehandStabilizationScale:1,strongFreehand:true,distanceCorrection:true,...(process.argv.includes('--before')?{}:{stabilizationGeometry:'freehand-v2'})};
function baseImage(brush){
  const pixels=new Uint8ClampedArray(width*height*4);
  const pulls=brush.settings?.pigment===0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4;
    if(brush.blend==='erase')pixels.set([...ink,255],i);
    else if((x>=574&&x<621&&y>=7&&y<73)||(pulls&&x<548&&x%28<13&&y>=9&&y<71)){
      pixels.set([225,122,64,224],i);
    }
  }
  return pixels;
}
function wetJob(settings,points,pixels,area){
  return {settings,points,destination:{pixels,area},reference:null,alphaLocked:false,selection:null,offset:{x:0,y:0}};
}
function render(brush){
  const seed=baseImage(brush),initial=brush.settings?.size??brush.size;
  let pixels=seed,commands=0,previewErrors=0,recordDifference=0,pixelDifferences=0;
  const changes=[];
  for(const [points,size=Math.min(initial,32)] of samples){
    const before=pixels;
    if(brush.settings){
      const settings={...brush.settings,size,color:ink};
      pixels=paintWet(wetJob(settings,points,before,area)).pixels;
      const preview=WetRaster.preview(settings,false,area,before.slice(),before,null,false);
      const path=new WetPath(settings);
      for(let i=0;i<points.length;i++){
        for(const batch of path.batches([points[i]],i===points.length-1)){
          for(const dab of batch.dabs){preview.stamp(dab);commands++;}
        }
        if(i%5===0)preview.pixels();
      }
      const shown=preview.pixels();
      if(!shown.every((v,i)=>v===pixels[i]))previewErrors++;
    }else{
      const b=new CanonicalBuilder({...brush,size,color:ink.map(n=>n/255)},[371,552],0,context);
      const stable=[];
      for(const p of points){b.accept(p);stable.push(...b.ready());}
      const tail=b.pendingTail()??b.commands.slice(b.published);
      const pending=tail.map(c=>Array.from(c));
      const final=b.finish();
      const record=b.record();
      if(pending.length!==final.length||pending.some((a,i)=>a.some((v,k)=>v!==final[i][k])))previewErrors++;
      const stream=[...stable,...final].map(c=>Array.from(c));
      assert.equal(stream.length,record.commands.length,brush.id);
      let error=0;
      for(const [index,command] of stream.entries()){
        command.forEach((v,k)=>error=Math.max(error,Math.abs(v-record.commands[index][k])));
      }
      recordDifference=Math.max(recordDifference,error);
      if(points===samples[2][0])validateRecord(JSON.parse(JSON.stringify(record)));
      commands+=record.commands.length;
      pixels=cpuReference(record,width,height,before);
      if(error){
        const shown=cpuReference({...record,commands:stream},width,height,before);
        if(!shown.every((v,i)=>v===pixels[i]))pixelDifferences++;
      }
    }
    let count=0;
    for(let i=0;i<pixels.length;i+=4)if(pixels[i]!==before[i]||pixels[i+1]!==before[i+1]||pixels[i+2]!==before[i+2]||pixels[i+3]!==before[i+3])count++;
    changes.push(count);
  }
  const {id,name}=brush;
  assert.ok(changes.some(Boolean),id);
  if(brush.settings)assert.equal(previewErrors,0,id);
  return {pixels,result:{id,name,category:studioCategory(brush),initial,commands,changes,previewUpdates:previewErrors,recordDifference,pixelDifferences}};
}
const w=width+32,h=height+35,top=104;
const sheet=createCanvas(w*3+40,h*50+top+20),ctx=sheet.getContext('2d');
const src=createCanvas(width,height),copy=src.getContext('2d');
function title(str,x,y,size=16,color='#20334a',strong=false){
  ctx.fillStyle=color;ctx.font=(strong?'bold ':'')+size+'px "Noto Sans CJK JP",sans-serif';ctx.fillText(str,x,y);
}
ctx.fillStyle='#edf0f2';ctx.fillRect(0,0,sheet.width,sheet.height);
title('ILLUSTRO    /    150 BRUSHES',34,47,28,'#183950',true);
title('点　｜　筆圧の強弱　｜　高速 S 字　｜　円　｜　折り返し　｜　細幅の曲線　｜　下色に重ね塗り',34,81,18);
title('前半は初期径（最大 32 px）　　細幅 5 px　　重ね塗り 32 px',1520,81,17);
const results=[];
for(const [i,brush] of catalog.entries()){
  const {pixels,result}=render(brush);
  const x=20+(i%3)*w,y=top+Math.floor(i/3)*h;
  ctx.fillStyle='#fff';ctx.fillRect(x,y,w-4,h-4);
  title(String(i+1).padStart(3,'0'),x+14,y+24,14,'#637689');
  title(result.name,x+60,y+24,16,'#183950',true);
  title(result.category,x+410,y+24,14,'#49657a');
  title(result.initial+' px',x+w-87,y+24,14,'#49657a');
  copy.putImageData(new ImageData(new Uint8ClampedArray(pixels),width,height),0,0);
  ctx.drawImage(src,x+14,y+27);
  results.push(result);
}
console.log('Stream and record',results.filter(r=>r.recordDifference||r.pixelDifferences).map(r=>[r.name,r.recordDifference,r.pixelDifferences]));
console.log('Changed on final contact',results.filter(r=>r.previewUpdates).map(r=>[r.name,r.previewUpdates]));
await writeFile(resolve(dir,'brushes.png'),sheet.toBuffer('image/png'));
await writeFile(resolve(dir,'brushes.json'),JSON.stringify(results,null,2)+'\n');
console.log('Brush count',results.length,'No change in some marks',results.filter(r=>r.changes.includes(0)).map(r=>r.name));

assert.ok(results.every(r=>!r.pixelDifferences),'Stream and record pixel mismatch');
