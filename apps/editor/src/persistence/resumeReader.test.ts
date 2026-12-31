import {afterEach,expect,it,vi} from 'vitest';
import type {WorkEntry} from './workLibrary';
import {resumeReader} from './resumeReader';

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
function setup(memory=4){
  vi.useFakeTimers();
  vi.stubGlobal('navigator',{deviceMemory:memory});
  const worker={postMessage:vi.fn(),terminate:vi.fn(),onmessage:vi.fn()};
  const reader=resumeReader(()=>worker as unknown as Worker);
  const entry={documentId:'art',width:3000,height:2501,protectedThrough:'123'} as WorkEntry;
  return {reader,worker,entry,send:(id:number,result:unknown)=>worker.onmessage({data:{id,result,ok:true}})};
}
it('keeps exactly one read outside the editor and consumes it once',async()=>{
  const {reader,worker,entry,send}=setup();
  reader.start(entry);reader.start(entry);
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  const result=reader.take('art');
  send(1,true);send(2,{safe:true});
  await expect(result).resolves.toEqual({safe:true});
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(reader.take('art')).toBeNull();
});
it('abandons unrelated, expired, timed out and stale reads without blocking a normal open',async()=>{
  const {reader,worker,entry,send}=setup();
  reader.start(entry);expect(reader.take('another')).toBeNull();
  reader.start(entry);vi.advanceTimersByTime(20_001);expect(reader.take('art')).toBeNull();
  reader.start(entry);const wait=reader.take('art');vi.advanceTimersByTime(2501);
  await expect(wait).resolves.toBeNull();
  reader.start(entry);const stale=reader.take('art');send(2,null);
  await expect(stale).resolves.toBeNull();
  expect(worker.terminate).toHaveBeenCalledTimes(4);
});
it('avoids speculation on large works or low-memory devices',()=>{
  const {reader,worker,entry}=setup();
  reader.start({...entry,width:8192,height:8192});
  reader.start({...entry,protectedThrough:'4000'});
  expect(worker.postMessage).not.toHaveBeenCalled();
  const low=setup(2);low.reader.start(entry);expect(low.worker.postMessage).not.toHaveBeenCalled();
});
