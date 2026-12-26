// Static production imports, including re-exports. Type-only edges do not execute.
// Run from the repository root with the locked Vite / Rolldown installation.
import {globSync,readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {parseSync} from 'rolldown/utils';

const roots=['apps/editor','packages/core','packages/brush','packages/brush-rt'];
const files=new Set(roots.flatMap(root=>globSync(root+'/src/**/*.{ts,js,mjs}')).filter(f=>!/(\.test|\.d)\.ts$/.test(f)));
const aliases=new Map(roots.slice(1).map(root=>['@illustro/'+root.slice(9),root+'/src/index.'+(root.endsWith('-rt')?'mjs':'ts')]));
for(const file of files){
  if(file.startsWith('packages/brush-rt/src/')&&file.endsWith('.mjs'))aliases.set('@rt/'+file.split('/').at(-1).slice(0,-4),file);
  if(file.startsWith('packages/brush/src/')&&file.endsWith('.ts'))aliases.set('@legacy/'+file.split('/').at(-1).slice(0,-3),file);
}
const graph=new Map(),stats=[],failures=[];
for(const file of [...files].sort()){
  const code=readFileSync(file,'utf8');
  const parsed=parseSync(file,code);
  if(parsed.errors.length)throw Error(file+': '+parsed.errors[0].message);
  const {staticImports,staticExports}=parsed.module;
  const requests=staticImports.filter(i=>!i.entries.length||i.entries.some(e=>!e.isType)).map(i=>i.moduleRequest.value);
  for(const e of staticExports.flatMap(g=>g.entries))if(e.moduleRequest&&!e.isType)requests.push(e.moduleRequest.value);
  const deps=new Set();
  for(const request of requests){
    const path=request.split('?')[0];
    const name=path.startsWith('.')?join(dirname(file),path):aliases.get(path);
    if(!name)continue;
    const target=[name,name+'.ts',name+'.js',name+'.mjs',name+'/index.ts'].find(n=>files.has(n));
    if(!target)continue;
    if(file.startsWith('packages/')&&target.startsWith('apps/')||
       target==='apps/editor/src/main.ts'||
       file.startsWith('apps/')&&target.startsWith('packages/')&&!aliases.has(path)||
       file.startsWith('apps/editor/src/persistence/')&&target.startsWith('apps/editor/src/ui/')){
      failures.push(file+' -> '+target);
    }
    // URL imports launch separate workers, not same-realm module initialization.
    if(!request.includes('?'))deps.add(target);
  }
  graph.set(file,[...deps].sort());
  stats.push({file,chars:code.length,lines:code.split('\n').length-1,imports:staticImports.length});
}
const visiting=new Set(),done=new Set(),stack=[];
function walk(file){
  if(done.has(file))return;
  if(visiting.has(file)){
    failures.push('cycle '+stack.slice(stack.indexOf(file)).concat(file).join(' -> '));return;
  }
  visiting.add(file);stack.push(file);
  for(const dep of graph.get(file))walk(dep);
  stack.pop();visiting.delete(file);done.add(file);
}
for(const file of graph.keys())walk(file);
stats.sort((a,b)=>b.chars-a.chars);
if(process.argv.includes('--json'))console.log(JSON.stringify({stats,dependencies:Object.fromEntries(graph),failures},null,2));
else{
  console.log('Production modules:',graph.size);
  console.table(stats.slice(0,8));
  for(const item of stats)if(item.chars>500000||item.imports>180)console.warn('Review responsibilities:',item.file);
}
if(failures.length){console.error(failures.join('\n'));process.exitCode=1;}
