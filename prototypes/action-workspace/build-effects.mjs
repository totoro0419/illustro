// From the repository root after npm ci. Only regenerates the marked inline bundle.
// The worker owns the filters. The window only decodes optional maps and builds inputs.
import {rolldown} from 'rolldown';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const target=resolve('prototypes/action-workspace/index.html');
const entry=resolve('apps/editor/src/effects/actionTrial.ts');
async function bundle(source){
 const build=await rolldown({
  input:entry,platform:'browser',
  plugins:[{name:'action-trial',
   resolveId(id){
    if(id===entry)return id;
    if(id==='@illustro/brush-rt')return resolve('packages/brush-rt/src/layer-mask-coverage.mjs');
    if(id==='@illustro/core')return resolve('packages/core/src/layerMask.ts');
   },
   load(id){if(id===entry)return source}
  }]
 });
 try{
  const {output}=await build.generate({format:'iife',minify:true});
  if(output.length!==1)throw Error('Effect bundle must be self-contained');
  return output[0].code.replace(/<\/script/gi,'<\\/script');
 }finally{await build.close()}
}
const worker=await bundle(String.raw`
import {applyRasterEffects} from './rasterFilters';
self.onmessage=({data:{pixels,width,height,mask,step}})=>{
 try{
  const out=applyRasterEffects(pixels,width,height,[step],mask);
  self.postMessage({out},[out.buffer])
 }catch(e){self.postMessage({error:e.message})}
};
`);
const license=await readFile('node_modules/fflate/LICENSE','utf8');
const archive=await bundle(String.raw`
import {Zip,ZipPassThrough} from 'fflate';
const chunks=[];
const pack=new Zip((error,data,final)=>{
 if(error)throw error;
 chunks.push(new Blob([data]));
 if(final)self.postMessage({archive:new Blob(chunks,{type:'application/zip'})})
});
self.onmessage=async({data:{name,file,end}})=>{
 try{
  if(end){pack.end();return}
  const entry=new ZipPassThrough(name);pack.add(entry);
  entry.push(new Uint8Array(await file.arrayBuffer()),true);self.postMessage({done:true})
 }catch(e){self.postMessage({error:e.message})}
};
`);

const api=await bundle("import {newEffect,rasterEffects} from './rasterSettings';import {parseCube,readDisplacementImage} from './imageEffectResources';window.trialFX={newEffect,rasterEffects,parseCube,readDisplacementImage};");
const html=await readFile(target,'utf8');
const marker=/\/\* begin R2 effects \*\/[\s\S]*?\/\* end R2 effects \*\//;
if(!marker.test(html))throw Error('Missing marker');
await writeFile(target,html.replace(marker,()=>['/* begin R2 effects */',api,'/* fflate '+license.trim()+' */','const archiveCode='+JSON.stringify(archive)+';','const filterWorkerCode='+JSON.stringify(worker)+';','/* end R2 effects */'].join('\n')));
