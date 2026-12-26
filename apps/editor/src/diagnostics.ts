// Deliberately separate from the unrestricted performance probe. No document,
// layer, brush, pointer, URL, exception text or arbitrary object is serialized.
type Metric=number|boolean|null;
type Snapshot={
  build:string;backend:string;tool:string;
  drawing:Record<string,Metric>;
  history:Record<string,Metric>;
  saving:Record<string,Metric>;
};
type Incident='script'|'rejection'|'storage'|'history'|'checkpoint';
const tools=new Set(['brush','eraser','eyedropper','transform','selection','move','paint','smartFill','rulers','shapes','smudge','fingerDrag','softBlur','repairInk']);
export function diagnostics(read:()=>Snapshot){
  const incidents:Array<{kind:Incident;second:number}>=[];
  function note(kind:Incident){
    try{
      if(incidents.length===16)incidents.shift();
      incidents.push({kind,second:Math.floor(performance.now()/1000)});
    }catch{/* Never interfere with recovery. */}
  }
  function report(){
    try{
      const {build,backend,tool,drawing,history,saving}=read();
      const numbers=(group:Record<string,Metric>)=>Object.fromEntries(Object.entries(group)
        .filter(([,value])=>value===null||typeof value==='boolean'||Number.isFinite(value)).slice(0,24));
      return JSON.stringify({
        build:/^[0-9a-f]{40}$/.test(build)?build:'local',
        backend:['WebGL2','WebGPU','canvas2d'].includes(backend)?backend:'unknown',
        tool:tools.has(tool)?tool:'other',
        drawing:numbers(drawing),history:numbers(history),saving:numbers(saving),incidents,
      },null,2);
    }catch{return '{"unavailable":true}';}
  }
  return {note,report,async copy(){
    try{await navigator.clipboard.writeText(report());return true;}catch{return false;}
  }};
}
