import {afterEach,expect,it,vi} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {workGallery} from './workGallery';
import type {WorkEntry} from './workLibrary';

afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
function setup(){
  const doc=new CoreDocument({width:16,height:16});
  const captureWorkThumbnail=vi.fn(async()=>new Blob());
  const storeThumbnail=vi.fn(async()=>true);
  const listWorks=vi.fn(async()=>({works:[] as WorkEntry[],lastWorkId:null as string|null}));
  const publish=vi.fn();
  const drawing={busy:false,captureWorkThumbnail};
  const gallery=workGallery({listWorks,storeThumbnail,repairThumbnail:async()=>({state:'current'})},{
    source:()=>({doc,drawing}),home:()=>true,deferPreview:()=>false,deferRepair:()=>false,publish,failed:vi.fn(),
  });
  return {gallery,captureWorkThumbnail,storeThumbnail,listWorks,publish};
}
it('ignores an older catalog response and any result from before reset',async()=>{
  const {gallery,listWorks,publish}=setup();
  let release!:()=>void;
  const held=new Promise<void>(r=>{release=r;});
  listWorks.mockImplementationOnce(async()=>{await held;return {works:[],lastWorkId:'old'};});
  const old=gallery.refresh();
  await gallery.refresh();release();await old;
  expect(publish).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenCalledWith({works:[],lastWorkId:null});
  const stale=gallery.refresh();gallery.reset();await stale;
  expect(publish).toHaveBeenCalledTimes(1);
});
it('cancels idle callbacks and never stores a capture invalidated during readback',async()=>{
  vi.useFakeTimers();
  const {gallery,captureWorkThumbnail,storeThumbnail}=setup();
  let run!:()=>void;
  const cancelIdleCallback=vi.fn();
  vi.stubGlobal('window',{requestIdleCallback:(fn:()=>void)=>{run=fn;return 42;},cancelIdleCallback});
  gallery.schedule();await vi.advanceTimersByTimeAsync(120);gallery.reset();run();
  expect(cancelIdleCallback).toHaveBeenCalledWith(42);
  expect(captureWorkThumbnail).not.toHaveBeenCalled();
  captureWorkThumbnail.mockImplementationOnce(async()=>{gallery.reset();return new Blob();});
  gallery.schedule();await vi.advanceTimersByTimeAsync(120);run();await Promise.resolve();
  expect(captureWorkThumbnail).toHaveBeenCalledOnce();
  expect(storeThumbnail).not.toHaveBeenCalled();
});
it('keeps only patches committed after the current list read started',async()=>{
  const {gallery,listWorks}=setup();
  const works=[{documentId:'a',name:'A',favorite:false},{documentId:'b',name:'B'}] as WorkEntry[];
  listWorks.mockResolvedValue({works,lastWorkId:'b'});
  await gallery.list();
  const slow=gallery.list();
  gallery.acknowledge('a',{favorite:true});
  gallery.acknowledge('a',{catalogFolder:'新規'});
  gallery.acknowledge('b',{trashedAt:10});
  const expected={works:[{documentId:'a',name:'A',favorite:true,catalogFolder:'新規'}],lastWorkId:null};
  expect(gallery.commitEdits()).toEqual(expected);
  expect(await slow).toEqual(expected);
  expect(await gallery.list()).toEqual({works,lastWorkId:'b'});
});
