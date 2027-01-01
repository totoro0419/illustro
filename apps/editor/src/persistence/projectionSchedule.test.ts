import {afterEach,expect,it,vi} from 'vitest';
import type {RevisionId} from '@illustro/core';
import type {ProjectionCheckpointDeltaV2} from './projectionCache';
import {projectionSchedule} from './projectionSchedule';

afterEach(()=>vi.useRealTimers());
function setup(){
  vi.useFakeTimers();
  const delta={} as ProjectionCheckpointDeltaV2;
  const source={interacting:false,hasPendingStrokes:false,deferBackground:false,busy:false,
    captureProjectionDelta:vi.fn(async()=>delta)};
  const store=vi.fn(async()=>true),stored=vi.fn();
  const queue=projectionSchedule({source:()=>source,head:()=>'r' as RevisionId,blocked:()=>false,
    editing:()=>true,store,stored,changed:()=>{}});
  return {queue,source,store,stored,delta};
}
it('cannot install a late read after reset, even with the same head and reused host',async()=>{
  const {source,queue,store}=setup();
  source.captureProjectionDelta.mockImplementationOnce(async()=>{queue.reset();return {} as ProjectionCheckpointDeltaV2;});
  await queue.capture();
  expect(store).not.toHaveBeenCalled();
  expect(queue.busy).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});
it('preserves a full seed requested during disk IO, then resumes exactly once',async()=>{
  const {queue,store,stored}=setup();
  store.mockImplementationOnce(async()=>{queue.requireFull(true);return true;});
  await queue.capture();
  expect(queue.diagnostics.fullSeedPending).toBe(true);
  expect(stored).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(810);
  expect(stored).toHaveBeenCalledTimes(1);
  expect(queue.diagnostics.fullSeedPending).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});
it('coalesces deferrals and retries a failed optional capture without blocking ink',async()=>{
  const {queue,source,stored}=setup();
  source.hasPendingStrokes=true;
  queue.note([]);queue.note([]);await queue.capture();
  expect(source.captureProjectionDelta).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(1);
  source.hasPendingStrokes=false;
  source.captureProjectionDelta.mockRejectedValueOnce(Error('busy'));
  await vi.advanceTimersByTimeAsync(301);
  expect(queue.busy).toBe(false);expect(queue.errors).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(800);
  expect(stored).toHaveBeenCalledTimes(1);
});
it('avoids rereading the same immutable checkpoint after a history round trip, except on reseed',async()=>{
  const {queue,source,store}=setup();
  await queue.capture();
  const op={kind:'brush.stroke'} as import('@illustro/core').SemanticOperation;
  queue.note([op]);queue.note([op]);await vi.advanceTimersByTimeAsync(810);
  expect(source.captureProjectionDelta).toHaveBeenCalledTimes(1);
  expect(queue.diagnostics.opsSinceLast).toBe(0);
  queue.requireFull(true);await queue.capture();
  expect(store).toHaveBeenCalledTimes(2);
});
it('backs off even at the interval while frames are slow and captures on recovery',async()=>{
  const {queue,source,store}=setup();
  source.deferBackground=true;
  for(let i=0;i<24;i++)queue.note([]);
  await vi.advanceTimersByTimeAsync(310);
  expect(store).not.toHaveBeenCalled();
  source.deferBackground=false;
  await vi.advanceTimersByTimeAsync(310);
  expect(store).toHaveBeenCalledTimes(1);
  expect(queue.diagnostics.opsSinceLast).toBe(0);
});
it('drops the optional delta list and reseeds after an extended burst',async()=>{
  const {queue,source}=setup();
  await queue.capture();
  const op={kind:'brush.stroke'} as import('@illustro/core').SemanticOperation;
  source.deferBackground=true;
  for(let i=0;i<120;i++)queue.note([op]);
  expect(queue.diagnostics.fullSeedPending).toBe(true);
  await vi.advanceTimersByTimeAsync(320);
  expect(source.captureProjectionDelta).toHaveBeenCalledTimes(1);
  source.deferBackground=false;
  await vi.advanceTimersByTimeAsync(320);
  expect(source.captureProjectionDelta).toHaveBeenLastCalledWith('r',undefined,'r');
  expect(queue.diagnostics.opsSinceLast).toBe(0);
});

it('keeps a saved image across an empty reopen and fully seeds on first edit',async()=>{
  const {queue,store,source}=setup();
  queue.useSaved('r' as RevisionId);
  await queue.capture();expect(store).not.toHaveBeenCalled();
  queue.note([]);
  await queue.capture();
  expect(source.captureProjectionDelta).toHaveBeenCalledWith('r',undefined,undefined);
  expect(store).toHaveBeenCalledTimes(1);
});
