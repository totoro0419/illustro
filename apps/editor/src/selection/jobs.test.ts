import {expect,it} from 'vitest';
import {SelectionJobs} from './jobs';

const rect={type:'rectangle' as const,x:2,y:3,width:5,height:7};

it('retiring old mask requests never releases another job’s drawing barrier',()=>{
  const jobs=new SelectionJobs();
  const magnetic=jobs.start('magnetic');
  const restore=jobs.start('restore');
  jobs.finish(magnetic);
  expect(jobs.pending).toBe(true);
  expect(jobs.owns(magnetic)).toBe(false);
  expect(jobs.owns(restore)).toBe(true);
  jobs.cancel();
  expect(jobs.pending).toBe(false);
  const named=jobs.start('named');
  jobs.cancel();
  expect(jobs.owns(named)).toBe(false);
});

it('applies queued shapes in input order, including recovery after a failed calculation',async()=>{
  const jobs=new SelectionJobs(),seen:string[]=[];
  const current=jobs.enqueue(rect,'replace')!;
  const result=jobs.drain(current,{shape:rect,mode:'replace'},async ({mode})=>{
    seen.push(mode);
    if(mode==='subtract')throw Error('expected');
  },()=>seen.push('failed'));
  expect(jobs.enqueue(rect,'subtract')).toBeUndefined();
  expect(jobs.enqueue(rect,'add')).toBeUndefined();
  await result;
  expect(seen).toEqual(['replace','subtract','failed','add']);
  expect(jobs.pending).toBe(false);
});

it('drops queued geometry on clear without reviving or unlocking a new document',async()=>{
  const jobs=new SelectionJobs(),seen:string[]=[];
  const current=jobs.enqueue(rect,'add')!;
  const result=jobs.drain(current,{shape:rect,mode:'add'},async ({mode})=>{seen.push(mode);},()=>{});
  jobs.enqueue(rect,'subtract');
  jobs.cancel();
  const restore=jobs.start('restore');
  await result;
  expect(seen).toEqual(['add']);
  expect(jobs.owns(restore)).toBe(true);
});
