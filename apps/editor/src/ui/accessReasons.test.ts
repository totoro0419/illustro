import {describe,expect,it} from 'vitest';
import {EditorController} from '../controller';
import {accessReason,drawingReason,installAccessState,explainAccess,forwardAccess} from './accessReasons';

function setup(){
  const editor=new EditorController(32,32);
  const state={
    ready:true,geometry:false,input:false,historyPending:false,historyFault:false,
    selection:'none' as 'none'|'area'|'empty',preview:false,mask:null as object|null,brush:'first',
  };
  installAccessState(()=>({...state,root:editor.document.root,layer:editor.selectedLayer}));
  return {state,editor,id:editor.selectedLayerId};
}
const control=(id:string)=>({id,dataset:{},closest:()=>null}) as unknown as HTMLElement;

describe('unavailable commands',()=>{
  it('checks the active layer at each attempt and distinguishes erasing from painting',()=>{
    const {editor,id}=setup();
    const edit=editor.document.begin('lock alpha');edit.setLayerAlphaLocked(id,true);edit.commit();
    expect(drawingReason()).toBeNull();
    expect(drawingReason('erase')?.action?.id).toBe('accessLocks');
    const lock=editor.document.begin('lock');lock.setLayerLocked(id,true);lock.commit();
    const head=editor.document.head;
    expect(drawingReason()?.message).toContain('レイヤーがロック');
    expect(editor.document.head).toBe(head);
    editor.undo();
    expect(drawingReason()).toBeNull();
    const hide=editor.document.begin('hide');hide.setLayerVisibility(id,false);hide.commit();
    expect(drawingReason()?.action?.id).toBe('accessLayers');
  });
  it('expires the explicit clear command if the empty selection is replaced',()=>{
    const {state}=setup();state.selection='empty';state.mask={};
    const action=drawingReason()?.action;
    expect(action?.id).toBe('selectionClear');expect(action?.valid?.()).toBe(true);
    state.mask={};
    expect(action?.valid?.()).toBe(false);
    state.selection='area';
    expect(drawingReason()).toBeNull();
  });
  it('does not duplicate a different brush or add to a different layer',()=>{
    const {state,editor}=setup();
    const brush=accessReason(control('brushRename')).action;
    expect(brush?.valid?.()).toBe(true);
    state.brush='second';expect(brush?.valid?.()).toBe(false);
    const add=accessReason(control('deleteLayer')).action;
    expect(add?.valid?.()).toBe(true);
    editor.addRasterLayer();expect(add?.valid?.()).toBe(false);
  });
  it('distinguishes no history from a preview, an operation in progress and a restoration fault',()=>{
    const {state}=setup(),redo=control('compactRedo');
    expect(accessReason(redo).message).toContain('やり直せる');
    state.preview=true;expect(accessReason(redo).message).toContain('プレビュー');
    state.input=true;expect(accessReason(redo).message).toContain('編集中');
    state.historyFault=true;expect(accessReason(redo).message).toContain('復元');
  });
  it('keeps proxies linked to the current source even when an editor is reused',()=>{
    setup();
    const old=control('source'),proxy=control('proxy');
    forwardAccess(proxy,old);let message='移動中';
    explainAccess(old,()=>({message}));
    expect(accessReason(proxy).message).toBe(message);
    message='確定中';expect(accessReason(proxy).message).toBe(message);
  });
});
