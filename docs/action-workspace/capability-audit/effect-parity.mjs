import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import vm from 'node:vm';
import {rolldown} from 'rolldown';
const OLD='b6170f6137749b57550c1ca0cf190a7bcefe57e3';
const sources=['apps/editor/src/effects/rasterFilters.ts','apps/editor/src/effects/rasterSettings.ts','apps/editor/src/effects/toneCurve.ts','apps/editor/src/effects/imageEffectResources.ts','packages/core/src/layerMask.ts','packages/brush-rt/src/layer-mask-coverage.mjs'];
// The production algorithm imported here must be byte-identical to pinned R2.
execFileSync('git',['diff','--exit-code',OLD,'--',...sources],{stdio:'inherit'});
const entry=resolve('apps/editor/src/effects/auditParity.ts');
const build=await rolldown({input:entry,platform:'browser',plugins:[{name:'old-r2-audit',resolveId(id){if(id===entry)return id;if(id==='@illustro/brush-rt')return resolve(sources[5]);if(id==='@illustro/core')return resolve(sources[4]);},load(id){if(id===entry)return "import {applyRasterEffects} from './rasterFilters';import {newEffect,rasterEffects} from './rasterSettings';import {parseCube} from './imageEffectResources';globalThis.oldAPI={applyRasterEffects,newEffect,rasterEffects,parseCube};"}}]});
let code;
try{code=(await build.generate({format:'iife'})).output[0].code}finally{await build.close()}
const common={Uint8Array,Uint8ClampedArray,Float32Array,Float64Array,Int32Array,Uint32Array,Uint16Array,ArrayBuffer,atob,btoa,console};
const sandbox={...common};vm.runInNewContext(code,sandbox);
const old=sandbox.oldAPI;
const html=await readFile('prototypes/action-workspace/index.html','utf8');
const workerCode=JSON.parse(html.match(/^const filterWorkerCode=(.*);$/m)[1]);
const results=[];
const w=11,h=9;
const source=Uint8ClampedArray.from({length:w*h*4},(_,i)=>i%4===3?[0,47,126,220,255][Math.floor(i/4)%5]:(i*73+Math.floor(i/4)*19)%256);
const mask=Uint8Array.from({length:w*h},(_,i)=>[0,64,128,255][i%4]);
const displacement={kind:'displacement',name:'audit map',width:2,height:2,bytes:Buffer.from([0,255,128,128,200,50,255,0]).toString('base64')};
const lut=old.parseCube('LUT_1D_SIZE 2\n0.2 0.1 0.3\n0.8 0.9 0.7','audit.cube');
const make=(kind)=>({...old.newEffect(kind),...(kind==='lut'?{resource:lut}:kind==='displace'||kind==='lens'?{resource:displacement}:{})});
let reply;
const self={postMessage(value){reply=value}};
vm.runInNewContext(workerCode,{...common,self});
function trial(step,m){reply=null;self.onmessage({data:{pixels:source.slice(),width:w,height:h,mask:m?.slice()??null,step}});if(!reply||reply.error)throw Error(reply?.error||'missing worker reply');return reply.out;}
for(const [kind,def] of Object.entries(old.rasterEffects)){
 const cases=[['default',make(kind),null],['masked',make(kind),mask],['strength', {...make(kind),strength:37},mask],...['normal','multiply','screen','difference'].map(blend=>['blend:'+blend,{...make(kind),strength:63,blend},mask])];
 for(let i=0;i<def.parameters.length;i++)for(const bound of ['min','max']){const step=make(kind);step.values[i]=def.parameters[i][bound];cases.push(['parameter:'+i+':'+bound,step,mask])}
 for(const [name,step,m] of cases){
  let expected,actual,oldError,trialError;
  try{expected=old.applyRasterEffects(source.slice(),w,h,[step],m?.slice()??null)}catch(e){oldError=e.message}
  try{actual=trial(step,m)}catch(e){trialError=e.message}
  const equal=oldError||trialError?false:Buffer.from(expected).equals(Buffer.from(actual));
  results.push({id:def.id,kind,case:name,status:equal?'equal':oldError&&trialError&&oldError===trialError?'both-rejected':'mismatch',oldError,trialError});
 }
}
const summary={effects:new Set(results.map(x=>x.id)).size,cases:results.length,equal:results.filter(x=>x.status==='equal').length,bothRejected:results.filter(x=>x.status==='both-rejected').length,mismatch:results.filter(x=>x.status==='mismatch').length,scope:'Single-effect algorithm with same RGBA input and optional selection mask. Does not establish UI, alpha lock, stack, preview, history or file parity.'};
await mkdir('audit-results',{recursive:true});await writeFile('audit-results/effect-parity.json',JSON.stringify({summary,results},null,2));
console.log(JSON.stringify(summary));for(const x of results.filter(x=>x.status!=='equal'))console.log(JSON.stringify(x));if(summary.mismatch)process.exitCode=1;
