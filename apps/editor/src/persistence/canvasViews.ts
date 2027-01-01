import {parseSavedCanvasView,type ViewState} from '../canvasView';

const key='illustro.canvas-views.v1';
// Optional view preferences only. Storage denial must not block document loading.
export function canvasViews(storage:()=>Pick<Storage,'getItem'|'setItem'>=()=>localStorage){
  let timer:ReturnType<typeof setTimeout>|undefined;
  let pending:{documentId:string;view:ViewState}|undefined;
  function entries(){
    const data:unknown=JSON.parse(storage().getItem(key)??'[]');
    return Array.isArray(data)?data:[];
  }
  function flush(){
    clearTimeout(timer);timer=undefined;
    const request=pending;if(!request)return;
    pending=undefined;
    try{
      const rest=entries().filter(item=>item?.documentId!==request.documentId);
      storage().setItem(key,JSON.stringify([request,...rest].slice(0,100)));
    }catch{}
  }
  function schedule(documentId:string,view:ViewState){
    if(pending&&pending.documentId!==documentId)flush();
    pending={documentId,view};
    clearTimeout(timer);timer=setTimeout(flush,450);
  }
  function read(documentId:string){
    try{return parseSavedCanvasView(entries().find(item=>item?.documentId===documentId)?.view);}
    catch{return null;}
  }
  return {schedule,read,flush};
}
