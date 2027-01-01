import {it,expect,vi} from 'vitest';
import {workEdits} from './workEdits';
import {normalizeCatalog,type WorkEntry} from '../persistence/workLibrary';

function deferred(){
  let resolve!:()=>void,reject!:(e:Error)=>void;
  const promise=new Promise<void>((ok,no)=>{resolve=ok;reject=no;});
  return {promise,resolve,reject};
}
const base={documentId:'a',favorite:false,name:'初期',catalogTags:[]} as unknown as WorkEntry;
it('merges unstarted choices and ignores a late failure without removing other fields',async()=>{
  const queue=workEdits(()=>{});
  const release=deferred();
  const old=queue.enqueue('a','favorite',{favorite:true},()=>release.promise);
  await Promise.resolve();
  const save=vi.fn(async()=>{});
  const skipped=queue.enqueue('a','favorite',{favorite:false},save);
  const latest=queue.enqueue('a','favorite',{favorite:true},save);
  const tags=queue.enqueue('a','folder',normalizeCatalog({folder:'  春 ',tags:['  花','花','桜']}),save);
  expect(queue.apply([base])[0]).toMatchObject({favorite:true,catalogFolder:'春',catalogTags:['花','桜']});
  expect(queue.apply([])).toEqual([]);
  release.reject(Error('stale'));
  await Promise.all([old,skipped,latest,tags]);
  expect(save).toHaveBeenCalledTimes(2);
  expect(queue.hasPending()).toBe(false);
});
it('rebases on acknowledged values and rolls back the failed field only',async()=>{
  const queue=workEdits(()=>{});
  const done=deferred();
  const release=deferred();
  const set=queue.enqueue('a','favorite',{favorite:true},()=>done.promise);
  await Promise.resolve();
  const clear=queue.enqueue('a','favorite',{favorite:false},()=>release.promise);
  done.resolve();await set;
  const saved={...base,favorite:true,catalogFolder:'春'};
  expect(queue.apply([saved])[0]).toMatchObject({favorite:false,catalogFolder:'春'});
  release.reject(Error('fail'));await expect(clear).rejects.toThrow('fail');
  expect(queue.apply([saved])).toEqual([saved]);
});
it('keeps an active work until the caller crosses the save barrier',async()=>{
  const queue=workEdits(()=>{});
  let ready!:()=>void;
  const held=deferred();
  const started=deferred();
  const action=queue.enqueue('a','trash',{trashedAt:1},async allow=>{ready=allow;started.resolve();await held.promise;},false);
  await started.promise;
  expect(queue.apply([base])).toEqual([base]);
  ready();expect(queue.apply([base])).toEqual([]);
  held.reject(Error('failed'));await expect(action).rejects.toThrow('failed');
  expect(queue.apply([base])).toEqual([base]);
});
