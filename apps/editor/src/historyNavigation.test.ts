import {describe,it,expect,vi} from 'vitest';
import {HistoryNavigation,type HistoryDirection} from './historyNavigation';
const deferred=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>resolve=r);return {promise,resolve};};
describe('continuous history navigation',()=>{
 it('accepts repeats while earlier presentation is held, preserving mixed command order',async()=>{
  const gate=deferred(),applied:HistoryDirection[]=[],states:boolean[]=[],errors:string[]=[];let first=true;
  const q=new HistoryNavigation({prepare:async()=>{},apply:async ds=>{applied.push(...ds);if(first){first=false;await gate.promise;}},state:()=>states.push(q.pending),failed:m=>errors.push(m)});
  q.enqueue('undo');await Promise.resolve();for(const d of ['undo','undo','redo','undo'] as const)expect(q.enqueue(d)).toBe(true);const barrier=q.barrier();gate.resolve();await barrier;
  expect(applied).toEqual(['undo','undo','undo','redo','undo']);expect(errors).toEqual([]);expect(q.diagnostics.accepted).toBe(5);expect(states).toContain(true);
 });
 it('includes only commands already admitted at the instant of a cold restore',async()=>{
  const first=deferred(),read=deferred(),finish=deferred();
  const admitted:HistoryDirection[]=[],batches:HistoryDirection[][]=[];
  const q=new HistoryNavigation({prepare:async()=>{},admit:d=>admitted.push(d),
   apply:async(ds,include)=>{
     if(batches.length){batches.push([...ds]);return;}
     await first.promise;
     batches.push([...ds,...include()]);
     expect(include()).toEqual([]);
     read.resolve();await finish.promise;
   },state:()=>{},failed:m=>{throw Error(m);}},true);
  q.enqueue('undo');await Promise.resolve();q.enqueue('redo');
  let published=false;
  const saved=q.barrier().then(()=>{published=true;});
  first.resolve();await read.promise;
  expect(q.diagnostics).toMatchObject({active:2,queued:0});
  q.enqueue('undo');expect(published).toBe(false);
  finish.resolve();await q.barrier();await saved;
  expect(batches).toEqual([['undo','redo'],['undo']]);
  expect(q.diagnostics.traces.map(t=>t.direction)).toEqual(admitted);
  expect(q.diagnostics.traces.map(t=>t.sequence)).toEqual([1,2,3]);
 });
 it('rolls back the entire prefix if the cold restore fails after claiming additional clicks',async()=>{
  const gate=deferred(),failed=vi.fn(),recover=vi.fn(async()=>{});
  const q=new HistoryNavigation({prepare:async()=>{},apply:async(_,include)=>{
   await gate.promise;include();throw Error('restore failed');
  },state:()=>{},recover,failed});
  q.enqueue('undo');await Promise.resolve();q.enqueue('redo');
  const saved=q.barrier();gate.resolve();
  await expect(saved).rejects.toThrow('restore failed');
  expect(recover).toHaveBeenCalledOnce();
  expect(failed).toHaveBeenCalledWith(expect.any(String),2);
  expect(q.diagnostics).toMatchObject({active:0,queued:0,pending:false,failures:1});
 });
 it('bounds admission explicitly without discarding any previously accepted command',async()=>{
  const gate=deferred(),applied:HistoryDirection[]=[],errors:string[]=[];const q=new HistoryNavigation({prepare:()=>gate.promise,apply:async ds=>{applied.push(...ds);},state:()=>{},failed:m=>errors.push(m)},false,3);
  expect(q.enqueue('undo')).toBe(true);expect(q.enqueue('redo')).toBe(true);expect(q.enqueue('undo')).toBe(true);expect(q.enqueue('redo')).toBe(false);expect(errors).toHaveLength(1);gate.resolve();await q.barrier();expect(applied).toEqual(['undo','redo','undo']);expect(q.diagnostics.refused).toBe(1);
 });
 it('reports failed work and rejects save barriers instead of pretending completion',async()=>{
  const errors:Array<[string,number]>=[];const q=new HistoryNavigation({prepare:async()=>{throw Error('GPU unavailable');},apply:async()=>{},state:()=>{},failed:(m,n)=>errors.push([m,n])});q.enqueue('undo');q.enqueue('redo');await expect(q.barrier()).rejects.toThrow('GPU unavailable');expect(errors).toEqual([['GPU unavailable',2]]);expect(q.diagnostics.accepted).toBe(2);expect(q.diagnostics.fault).toBe('GPU unavailable');
 });
 it('projects an admitted burst once, including commands beyond the old 32-item slice',async()=>{
  const gate=deferred(),batches:HistoryDirection[][]=[];let states=0;const q=new HistoryNavigation({prepare:()=>gate.promise,apply:async ds=>{batches.push([...ds]);},state:()=>{states++;},failed:m=>{throw Error(m);}},true);
  const commands=Array.from({length:96},(_,i)=>i%3===0?'redo':'undo') as HistoryDirection[];
  for(const d of commands)expect(q.enqueue(d)).toBe(true);expect(states).toBe(1);
  let saved=false;const save=q.barrier().then(()=>{saved=true;});await Promise.resolve();expect(saved).toBe(false);
  gate.resolve();await save;expect(batches).toEqual([commands]);expect(q.diagnostics.batches).toBe(1);expect(q.diagnostics.traces.map(t=>t.sequence)).toEqual(commands.map((_,i)=>i+1));
 });
});

it('admits each target synchronously before the first GPU barrier',async()=>{
 const gate=deferred(),events:string[]=[],q=new HistoryNavigation({admit:d=>events.push('admit '+d),prepare:()=>{events.push('gpu');return gate.promise;},apply:async ds=>{events.push(...ds);},state:()=>{},failed:m=>{throw Error(m);}});
 q.enqueue('undo');q.enqueue('undo');expect(events).toEqual(['admit undo','gpu','admit undo']);gate.resolve();await q.barrier();expect(events.slice(-2)).toEqual(['undo','undo']);
});

it('rejects the failed batch, holds new input during recovery and reopens save and navigation',async()=>{
 const restoring=deferred(),gate=deferred(),events:string[]=[];
 let first=true;
 const q=new HistoryNavigation({
  prepare:async()=>{},state:()=>{},failed:(_message,n)=>{if(n)events.push('failed '+n);},
  apply:async directions=>{
    if(first){first=false;await gate.promise;throw Error('display lost');}
    events.push(...directions);
  },
  recover:async()=>{events.push('restore');await restoring.promise;},
 });
 q.enqueue('undo');await Promise.resolve();q.enqueue('redo');
 const save=q.barrier();gate.resolve();
 await expect(save).rejects.toThrow('display lost');
 expect(q.enqueue('undo')).toBe(false);
 await expect(q.barrier()).rejects.toThrow('display lost');
 restoring.resolve();await restoring.promise;await Promise.resolve();
 expect(q.diagnostics).toMatchObject({pending:false,fault:null,failures:1,lastFailure:'display lost'});
 await q.barrier();expect(q.enqueue('undo')).toBe(true);await q.barrier();
 expect(events).toEqual(['restore','failed 2','undo']);
});

it('keeps barriers closed when the original revision cannot be restored',async()=>{
 const reported=deferred();
 const q=new HistoryNavigation({prepare:async()=>{throw Error('lost');},apply:async()=>{},state:()=>{},
   recover:async()=>{throw Error('wrong revision');},failed:()=>reported.resolve()});
 q.enqueue('undo');await reported.promise;
 await expect(q.barrier()).rejects.toThrow('wrong revision');
 expect(q.enqueue('redo')).toBe(false);
});
