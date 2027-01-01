import type {WorkEntry} from '../persistence/workLibrary';

type Patch=Partial<Pick<WorkEntry,'favorite'|'catalogFolder'|'catalogTags'|'name'|'updatedAt'|'trashedAt'>>;
type Edit={patch:Patch;visible:boolean};
type Lane={pending:Map<string,Edit>;tail:Promise<void>};

/** Project only pending catalog fields onto fresh entries. Commands carry absolute
 * values, and are serialized per document (document switches use an extra lane).
 * Stale completions must neither undo newer input nor report obsolete failures. */
export function workEdits(changed:(id:string,settled?:boolean)=>void){
  const lanes=new Map<string,Lane>();
  let switching=Promise.resolve();
  const apply=(works:readonly WorkEntry[])=>{
    if(!lanes.size)return works;
    const result:WorkEntry[]=[];
    for(const work of works){
      const lane=lanes.get(work.documentId);
      let row=work;
      if(lane)for(const edit of lane.pending.values())if(edit.visible)row={...row,...edit.patch};
      if(!row.trashedAt)result.push(row);
    }
    return result;
  };
  function enqueue(
    id:string,kind:'favorite'|'folder'|'organize'|'name'|'trash'|'copy',patch:Patch,
    write:(ready:()=>void)=>Promise<unknown>,visible=true,
  ){
    const lane=lanes.get(id)??{pending:new Map<string,Edit>(),tail:Promise.resolve()};
    const edit={patch,visible},exclusive=kind==='name'||kind==='trash'||kind==='copy';
    lanes.set(id,lane);
    // A batch folder move must not swallow the tags from an earlier
    // single-work edit. Preserve the order of different pending commands.
    lane.pending.delete(kind);
    lane.pending.set(kind,edit);
    const current=()=>lane.pending.get(kind)===edit;
    const ready=()=>{if(current()&&!edit.visible){edit.visible=true;changed(id);}};
    const previous=exclusive?Promise.all([lane.tail,switching]):lane.tail;
    const job=previous.then(async()=>{
      if(!current())return;
      try{await write(ready);}
      catch(error){if(current())throw error;}
      finally{
        if(current()){
          lane.pending.delete(kind);
          if(!lane.pending.size)lanes.delete(id);
          changed(id,true);
        }
      }
    });
    lane.tail=job.catch(()=>{});
    if(exclusive)switching=lane.tail;
    changed(id);
    return job;
  }
  return {enqueue,apply,busy:(id:string)=>lanes.has(id),hasPending:()=>lanes.size>0};
}
