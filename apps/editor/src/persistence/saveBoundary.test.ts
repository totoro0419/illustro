import {afterEach,expect,it,vi} from 'vitest';
import {CoreDocument,type CorePersistenceSnapshotV1,type LayerId,type RevisionId} from '@illustro/core';
import {exportSelectionSections,importSelectionSections} from '../selection/native';
import type {SelectionRect} from '../strokeSelection';
import {PersistenceCoordinator} from './coordinator';
import {createPortableDocument,openPortableDocument,type PreservedPortableData} from './portable';

vi.mock('../selection/store',()=>({listSavedSelections:async()=>[]}));
afterEach(()=>vi.unstubAllGlobals());

function latch<T>(){
  let release!:(value:T)=>void;
  const promise=new Promise<T>(resolve=>{release=resolve;});
  return {promise,release};
}
const rect=(x:number)=>({x,y:0,width:1,height:1});
const mask=(x:number)=>({width:16,height:1,alpha:new Uint8Array(16).fill(123,x,x+1)});

async function setup(){
  // A delayed picker and an in-memory file. Exercise the actual save payload,
  // portable encoding and read-back without IndexedDB or a browser.
  const picker=latch<void>(),choose=vi.fn(async()=>{
    await picker.promise;
    let file:File;
    return {createWritable:async()=>({write:async(data:Blob)=>{file=new File([data],'work');},close:async()=>{}}),
      getFile:async()=>file};
  });
  class Writer{
    onmessage!:(event:unknown)=>void;
    async postMessage(m:{id:number;type:string;snapshot:CorePersistenceSnapshotV1;selectedLayerId:LayerId;
        selection:SelectionRect|null;preserved:PreservedPortableData}){
      try{
        const result=m.type==='encode-save'?await createPortableDocument({
          document:CoreDocument.restore({snapshot:m.snapshot,blockPayloads:new Map()}),
          selectedLayerId:m.selectedLayerId,selection:m.selection,preserved:m.preserved
        }):{};
        this.onmessage({data:{id:m.id,ok:true,result}});
      }catch(error){this.onmessage({data:{id:m.id,ok:false,error:String(error)}});}
    }
    terminate(){}
  }
  const events=new EventTarget();
  vi.stubGlobal('window',globalThis);vi.stubGlobal('document',events);
  vi.stubGlobal('addEventListener',events.addEventListener.bind(events));
  vi.stubGlobal('removeEventListener',events.removeEventListener.bind(events));
  vi.stubGlobal('Worker',Writer);vi.stubGlobal('showSaveFilePicker',choose);
  const doc=new CoreDocument({width:16,height:1}),layer=doc.defaultRasterLayerId;
  const state={selectedLayerId:layer,selection:rect(0) as SelectionRect|null};
  const c=new PersistenceCoordinator();
  await c.initialize({document:doc,selectedLayerId:layer},null,{manifestExtras:{},
    optionalSections:await exportSelectionSections(doc.root.documentId,16,1,mask(0))});
  const capture=vi.fn(()=>{
    const sections=exportSelectionSections(doc.root.documentId,16,1,state.selection?mask(state.selection.x):null);
    return ()=>sections;
  });
  c.setSaveAttachmentProvider(capture);
  return {c,doc,layer,picker,choose,capture,state};
}

it('captures a queued move and Undo with their selection and Redo, before later edits or picker completion',async()=>{
  const {c,doc,layer,picker,choose,capture,state}=await setup();
  try{
    const boundary=latch<RevisionId>();
    const save=c.save(doc,layer,false,boundary.promise,()=>state);
    expect(choose).toHaveBeenCalledOnce();
    expect(capture).not.toHaveBeenCalled();
    const move=doc.begin('move'),next=move.addRasterLayerAbove(layer);
    const target=move.commit().revision.id;
    const edit=doc.begin('pending edit');edit.renameLayer(next,'redo');
    const redo=edit.commit().revision.id;doc.undo();
    state.selectedLayerId=next;state.selection=rect(6);
    boundary.release(doc.head);
    await boundary.promise;
    expect(capture).toHaveBeenCalledOnce();
    state.selectedLayerId=layer;state.selection=rect(10);
    const after=doc.begin('after save');after.renameLayer(layer,'later');
    const later=after.commit().revision.id;
    picker.release();
    const saved=await openPortableDocument((await save).bytes);
    expect(saved.document.head).toBe(target);
    expect(saved.document.hasRevision(later)).toBe(false);
    expect(saved.selectedLayerId).toBe(next);
    expect(saved.selection).toEqual(rect(6));
    expect(await importSelectionSections(saved.preserved,'restored',16,1)).toEqual(mask(6));
    saved.document.redo();expect(saved.document.head).toBe(redo);
  }finally{c.destroy();}
});

it('pins a normal pen save at the click and drops old packed alpha when selection is cleared',async()=>{
  const {c,doc,layer,picker,capture,state}=await setup();
  try{
    const pen=latch<RevisionId>();
    state.selection=null;
    const save=c.save(doc,layer,false,pen.promise,state.selection);
    expect(capture).toHaveBeenCalledOnce();
    state.selection=rect(4);
    const edit=doc.begin('stroke');edit.renameLayer(layer,'pen');
    const target=edit.commit().revision.id;
    pen.release(target);
    const after=doc.begin('later');after.renameLayer(layer,'later');
    const later=after.commit().revision.id;
    picker.release();
    const saved=await openPortableDocument((await save).bytes);
    expect(saved.document.head).toBe(target);
    expect(saved.document.hasRevision(later)).toBe(false);
    expect(saved.selection).toBeNull();
    expect(saved.preserved.optionalSections.some(s=>s.id==='c06.selection.active')).toBe(false);
    expect(await importSelectionSections(saved.preserved,'restored',16,1)).toBeNull();
  }finally{c.destroy();}
});

it('rejects a stale ordered boundary before collecting another revision’s attachments',async()=>{
  const {c,doc,layer,picker,capture,state}=await setup();
  try{
    const stale=doc.head;
    const edit=doc.begin('move');edit.renameLayer(layer,'moved');edit.commit();
    picker.release();
    await expect(c.save(doc,layer,false,Promise.resolve(stale),()=>state)).rejects.toThrow('保存対象');
    expect(capture).not.toHaveBeenCalled();
    expect(c.state.saving).toBe(false);
  }finally{c.destroy();}
});
