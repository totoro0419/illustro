import {describe,expect,it} from 'vitest';
import {EditorController} from '../controller';
import {LayerListState} from './listState';

describe('layer panel ownership',()=>{
  it('selects a visible range without changing the paint layer or creating history',()=>{
    const editor=new EditorController(),first=editor.selectedLayerId;
    const hidden=editor.addRasterLayer(),middle=editor.addRasterLayer(),last=editor.addRasterLayer();
    const state=new LayerListState(),head=editor.document.head,visible=[last,middle,first];
    state.reconcile(editor.document);
    state.toggleBatch();
    state.select(first,visible,false);
    state.select(last,visible,true);
    expect(state.ids).toEqual(new Set(visible));
    expect(state.ids.has(hidden)).toBe(false);
    state.limitTo(new Set([middle]));
    state.select(last,visible,true);
    expect(state.ids).toEqual(new Set([middle,last]));
    state.toggleBatch();
    state.select(first,visible,false);
    expect(state.ids.size).toBe(0);
    expect(editor.selectedLayerId).toBe(last);
    expect(editor.document.head).toBe(head);
  });

  it('retires removed targets and rebuilds for a different work even if row metadata matches',()=>{
    const editor=new EditorController(),first=editor.selectedLayerId,second=editor.addRasterLayer();
    const state=new LayerListState(),ids=state.ids;
    state.reconcile(editor.document);
    state.toggleBatch();
    state.select(second,[second,first],false);
    expect(state.needsRows('same')).toBe(true);
    const tx=editor.document.begin('remove layer');
    tx.deleteRasterLayers(new Set([second]));tx.commit();
    state.reconcile(editor.document);
    expect(ids.size).toBe(0);
    expect(state.needsRows('same')).toBe(false);
    state.select(first,[first],false);
    state.collapsed.add(first);
    const other=new EditorController();
    state.reconcile(other.document);
    expect(state.isCurrent(editor.document)).toBe(false);
    expect(state.batchMode).toBe(false);
    expect(ids.size).toBe(0);
    expect(state.collapsed.size).toBe(0);
    expect(state.needsRows('same')).toBe(true);
    expect(state.isCurrent(other.document)).toBe(true);
  });
});
