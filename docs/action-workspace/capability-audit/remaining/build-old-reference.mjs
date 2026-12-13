import {rolldown} from 'rolldown';
import {writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const root=resolve(process.argv[2]), entry=resolve(root,'apps/editor/src/effects/auditReference.ts');
const source="import {applyRasterEffects} from './rasterFilters';import {newEffect,rasterEffects} from './rasterSettings';import {parseCube} from './imageEffectResources';window.oldFX={applyRasterEffects,newEffect,rasterEffects,parseCube};";
const build=await rolldown({input:entry,platform:'browser',plugins:[{name:'old-audit',resolveId(id){if(id===entry)return id;if(id==='@illustro/brush-rt')return resolve(root,'packages/brush-rt/src/layer-mask-coverage.mjs');if(id==='@illustro/core')return resolve(root,'packages/core/src/layerMask.ts')},load(id){if(id===entry)return source}}]});
try{const {output}=await build.generate({format:'iife'});if(output.length!==1)throw Error('reference not standalone');await mkdir('audit-results',{recursive:true});await writeFile('audit-results/old-reference.js',output[0].code)}finally{await build.close()}
