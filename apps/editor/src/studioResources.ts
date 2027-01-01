import type {FoundationPreset} from '@illustro/brush-rt';

type P=FoundationPreset;
type Factory=()=>P['resources'];
// Only immutable recipes registered here may defer resource creation. Imported
// brushes always go through the regular validator. Structured clones, history
// and JSON exports receive ordinary, complete, editable resource dictionaries.
const pending=new WeakMap<P,Factory>();
export function deferResources(p:P,build:Factory):P{
 pending.set(p,build);
 Object.defineProperty(p,'resources',{enumerable:true,configurable:true,get(){
  const resources=build();
  pending.delete(p);
  Object.defineProperty(p,'resources',{enumerable:true,configurable:true,writable:true,value:resources});
  return resources;
 }});
 return p;
}
export function copyCatalogPreset(p:P,validate?:(p:P)=>P):P{
 const build=pending.get(p);
 if(!build)return structuredClone(validate?validate(p):p);
 const descriptor=Object.getOwnPropertyDescriptors(p);
 descriptor.resources={enumerable:true,configurable:true,writable:true,value:{}};
 return deferResources(structuredClone(Object.defineProperties({} as P,descriptor)),build);
}
