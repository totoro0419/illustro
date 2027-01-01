export function isBoundary(id:string){
 try{
  const value=localStorage.getItem('illustro.boundary.'+id);
  if(value!==null)return value==='true';
 }catch{}
 return !/airbrush|watercolor|watercolour|smudge|blend/i.test(id);
}
