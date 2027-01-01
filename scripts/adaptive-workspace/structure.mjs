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
const editor='apps/editor/src/';
const [focus,symbol]=(process.argv.find(arg=>arg.startsWith('--focus='))?.slice(8)??'').split('#');
const overview=process.argv.includes('--functions');
if(focus&&!files.has(editor+focus))throw Error('Expected a path under '+editor+': '+focus);

// Optional drill-down. Keep the normal gate on the cheap import parser.
// Syntactic hints only: aliases, indirect calls and shadowing require manual review.
function indexFunctions(program,code,detail){
  const lines=[0],items=[];
  for(let i=0;i<code.length;i++)if(code[i]==='\n')lines.push(i+1);
  function line(offset){
    let lo=0,hi=lines.length;
    while(lo+1<hi){const mid=(lo+hi)>>1;if(lines[mid]<=offset)lo=mid;else hi=mid;}
    return lo+1;
  }
  function visit(node,parent,owner){
    if(!node||typeof node!=='object')return;
    if(Array.isArray(node)){for(const child of node)visit(child,parent,owner);return;}
    if(!node.type)return;
    if(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(node.type)){
      const start=line(node.start),end=line(node.end-1);
      const name=node.id?.name??parent.key?.name??parent.id?.name??parent.left?.property?.name??'(callback)';
      owner={name,start,lines:end-start+1};
      if(detail){owner.calls=new Set();owner.writes=new Set();}
      items.push(owner);
    }
    if(owner&&detail){
      const call=node.type==='CallExpression'?node.callee:null;
      if(call?.name||call?.property?.name)owner.calls.add(call.name??call.property.name);
      if(node.type==='AssignmentExpression'||node.type==='UpdateExpression'){
        const target=node.left??node.argument;
        if(target.type==='Identifier'||target.type==='MemberExpression')
          owner.writes.add(code.slice(target.start,Math.min(target.end,target.start+80)));
      }
    }
    for(const value of Object.values(node))if(value&&typeof value==='object')visit(value,node,owner);
  }
  visit(program,null,null);
  if(detail)for(const item of items){item.calls=[...item.calls];item.writes=[...item.writes];}
  return items.sort((a,b)=>b.lines-a.lines);
}

function invalidDependency(file,target){
  if(file.startsWith('packages/')&&target.startsWith('apps/')||target===editor+'main.ts')return true;
  if(file.startsWith(editor+'persistence/')&&target.startsWith(editor+'ui/'))return true;
  // Panels consume typed ports and public brush functions, never live renderer internals.
  if(file.startsWith(editor+'ui/')&&(
    ['brushSurface','deferredInk','strokeHandoff','color/canvasSampler','artwork/canvasRuler'].some(x=>target===editor+x+'.ts')||
    target.endsWith('.worker.ts')))return true;
  return ['deferredInk','color/canvasSampler','selection/jobs','transform/sources'].some(x=>file===editor+x+'.ts')&&
    (target.startsWith(editor+'ui/')||target===editor+'brushSurface.ts');
}
for(const file of [...files].sort()){
  const code=readFileSync(file,'utf8');
  const parsed=parseSync(file,code);
  if(parsed.errors.length)throw Error(file+': '+parsed.errors[0].message);
  const {staticImports,staticExports}=parsed.module;
  const requests=staticImports.filter(i=>!i.entries.length||i.entries.some(e=>!e.isType)).map(i=>i.moduleRequest.value);
  for(const e of staticExports.flatMap(g=>g.entries))if(e.moduleRequest&&!e.isType)requests.push(e.moduleRequest.value);
  // Check literal lazy imports too, without adding asynchronous edges to the static cycle graph.
  const lazy=parsed.module.dynamicImports.flatMap(({moduleRequest:{start,end}})=>{
    const literal=code.slice(start,end);
    return /^['"][^'"]+['"]$/.test(literal)?[literal.slice(1,-1)]:[];
  });
  const deps=new Set();
  for(const request of new Set([...requests,...lazy])){
    const path=request.split('?')[0];
    const name=path.startsWith('.')?join(dirname(file),path):aliases.get(path);
    if(!name)continue;
    const target=[name,name+'.ts',name+'.js',name+'.mjs',name+'/index.ts',name.replace(/\.js$/,'.ts')].find(n=>files.has(n));
    if(!target)continue;
    // The deployment-only boot script is the root that starts the editor.
    // Its single lazy entry is not an application module importing its caller.
    const entry=file===editor+'r2-preview-bootstrap.js'&&request==='./main.ts'&&!requests.includes(request);
    if(!entry&&invalidDependency(file,target)||file.startsWith('apps/')&&target.startsWith('packages/')&&!aliases.has(path)){
      failures.push(file+' -> '+target);
    }
    // URL imports launch separate workers, not same-realm module initialization.
    if(!request.includes('?')&&requests.includes(request))deps.add(target);
  }
  graph.set(file,[...deps].sort());
  const stat={file,chars:code.length,lines:code.split('\n').length-1,imports:staticImports.length};
  if(overview||file===editor+focus){
    const functions=indexFunctions(parsed.program,code,file===editor+focus);
    stat.functions=file===editor+focus
      ?functions.filter(fn=>!symbol||fn.name===symbol||fn.calls.includes(symbol)||fn.writes.includes(symbol))
      :functions.filter(fn=>fn.lines>=100);
  }
  stats.push(stat);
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
if(focus){
  const file=editor+focus;
  console.log(JSON.stringify({...stats.find(s=>s.file===file),uses:graph.get(file),
    usedBy:[...graph].filter(([,dependencies])=>dependencies.includes(file)).map(([path])=>path)},null,2));
}else if(process.argv.includes('--json'))console.log(JSON.stringify({stats,dependencies:Object.fromEntries(graph),failures},null,2));
else{
  console.log('Production modules:',graph.size);
  console.table(stats.slice(0,8));
  for(const item of stats)if(item.chars>500000||item.imports>180)console.warn('Review responsibilities:',item.file);
}
if(failures.length){console.error(failures.join('\n'));process.exitCode=1;}
