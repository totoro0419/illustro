import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {previewChannel} from './previewChannel';
import {PREVIEW_VERSION} from './previewImages';
import {previewRepairs} from './previewRepairs';
import type {WorkEntry} from './workLibrary';

beforeEach(()=>vi.useFakeTimers());
afterEach(()=>vi.useRealTimers());

const work=(id='a',current=false)=>({documentId:id,revisionId:'r',thumbnailRevision:current?'r':null,
  thumbnailToken:id,thumbnailVersion:PREVIEW_VERSION}) as WorkEntry;
function setup(){
  const step=vi.fn<Parameters<typeof previewRepairs>[0]['step']>(async()=>({state:'complete'}));
  const status=vi.fn(),changed=vi.fn(),capture=vi.fn(()=>false);
  const jobs=previewRepairs({home:()=>true,defer:()=>false,capture,status,changed,step});
  return {jobs,step,status,changed,capture};
}
it('prioritizes visible works, keeps incremental batches together and skips verified images',async()=>{
  const {jobs,step}=setup();
  jobs.sync([work(),work('b'),work('c',true)]);
  step.mockResolvedValueOnce({state:'pending'});
  jobs.request('b','visible');
  await vi.runAllTimersAsync();
  expect(step.mock.calls.map(args=>args[0])).toEqual(['b','b','a']);
});
it('forces legacy and damaged current images, but does not replay a refresh with an older token',async()=>{
  const {jobs,step}=setup();
  const works=[{...work('a',true),thumbnailVersion:0},work('b',true)];
  jobs.sync(works);jobs.request('b','broken');
  await vi.runAllTimersAsync();jobs.sync(works);await vi.runAllTimersAsync();
  expect(step.mock.calls).toEqual([['b','r',true,false],['a','r',true,false]]);
  jobs.request(null,'manual');await vi.runAllTimersAsync();
  expect(step.mock.calls.slice(-2)).toEqual([['a','r',true,true],['b','r',true,true]]);
});
it('does not starve other works and permits retry after failure even without a document edit',async()=>{
  const {jobs,step,status}=setup();
  step.mockImplementation(async id=>({state:id==='a'?'unavailable':'complete'}));
  jobs.sync([work(),work('b')]);await vi.runAllTimersAsync();
  expect(step.mock.calls.map(args=>args[0])).toEqual(['a','b','a','a']);
  expect(status).toHaveBeenCalledWith('a','failed');
  step.mockResolvedValue({state:'complete'});
  jobs.request('a','manual');await vi.runAllTimersAsync();
  expect(step).toHaveBeenLastCalledWith('a','r',true,true);
  jobs.sync([{...work('a',true),thumbnailToken:'new'}]);
  expect(status).toHaveBeenLastCalledWith('a','ready');
});
it('drops a repair after a new edit, and gives idle capture priority over rebuilding',async()=>{
  const {jobs,step,changed,capture}=setup();
  let done!:()=>void;
  step.mockImplementationOnce(()=>new Promise(resolve=>{done=()=>resolve({state:'complete'});}));
  jobs.sync([work()]);await vi.advanceTimersByTimeAsync(100);
  capture.mockReturnValue(true);
  jobs.sync([{...work(),revisionId:'r2'}]);
  done();await vi.advanceTimersByTimeAsync(400);
  expect(changed).not.toHaveBeenCalled();
  expect(jobs.saved('a','r')).toBe(false);
  expect(jobs.saved('a','r2')).toBe(true);
  await vi.runAllTimersAsync();
  expect(step).toHaveBeenCalledOnce();expect(changed).toHaveBeenCalledOnce();
});
it('restarts only the preview worker on a lost reply and ignores its late message',async()=>{
  const create=vi.fn(()=>({postMessage:vi.fn(),terminate:vi.fn()}) as unknown as Worker);
  const channel=previewChannel(create);
  const first=channel.send('library-preview-step',{});
  const rejected=expect(first).rejects.toThrow('Preview worker stopped');
  await vi.advanceTimersByTimeAsync(10000);await rejected;
  expect(create.mock.results[0]!.value.terminate).toHaveBeenCalledOnce();
  const second=channel.send('library-preview-step',{});
  const notify=(index:number,result:string)=>create.mock.results[index]!.value.onmessage({data:{id:2,ok:true,result}});
  notify(0,'stale');notify(1,'valid');
  expect(await second).toBe('valid');
  await vi.runAllTimersAsync();
  expect(create.mock.results[1]!.value.terminate).toHaveBeenCalledOnce();
});
