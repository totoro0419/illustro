import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {WorkEntry} from '../persistence/workLibrary';
import type {PreviewSize} from '../persistence/previewImages';
import {galleryImages} from './galleryImages';

const work={documentId:'a',revisionId:'r',thumbnailRevision:'r',thumbnailToken:'1',width:1800,height:1200} as WorkEntry;
const id=work.documentId;
const blob=(width=100)=>{
  const header=new DataView(new ArrayBuffer(24));
  header.setUint32(0,0x89504e47);header.setUint32(4,0x0d0a1a0a);
  header.setUint32(16,width);header.setUint32(20,80);
  return new Blob([header],{type:'image/png'});
};
const decode=vi.fn(async()=>{});
beforeEach(()=>{
  vi.useFakeTimers();
  vi.stubGlobal('Image',class{
    naturalWidth=100;naturalHeight=80;decode=decode;
  });
  vi.spyOn(URL,'revokeObjectURL');
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();vi.useRealTimers();decode.mockClear();});
function setup(){
  const read=vi.fn(async(_id:string,_revision:string,_size:PreviewSize):Promise<Blob|null>=>blob());
  const repair=vi.fn(),changed=vi.fn();
  const view=galleryImages({read,repair,changed,visible:x=>x===id});
  const sync=(current:WorkEntry)=>view.sync(new Map([[id,current]]));
  return {read,repair,changed,view,sync};
}
const flush=()=>vi.advanceTimersByTimeAsync(0);

it('displays a tiny preview while the full one loads and deduplicates cover and grid requests',async()=>{
  const {view,read}=setup();
  let release!:(image:Blob)=>void;
  read.mockResolvedValueOnce(blob()).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  view.request(work);view.request(work,true);view.request(work);
  await flush();
  expect(view.get(work).image?.size).toBe('tiny');
  release(blob());await flush();
  expect(read.mock.calls.map(call=>call[2])).toEqual(['tiny','card','large']);
  expect(view.get(work).image?.size).toBe('large');
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  view.sync(new Map());
});

it('keeps a stale but readable card until a matching image has decoded',async()=>{
  const {view,read,sync}=setup();
  const stale={...work,revisionId:'next'};
  view.request(stale);await flush();
  expect(read.mock.calls[0]?.[1]).toBe('r');
  const old=view.get(stale);
  expect(old.stale).toBe(true);
  expect(old.image?.size).toBe('card');
  const fresh={...stale,thumbnailRevision:'next',thumbnailToken:'2'};
  sync(fresh);
  let release!:()=>void;
  decode.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  view.request(fresh);await flush();
  expect(view.get(fresh).image).toBe(old.image);
  expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(old.image!.url);
  release();await flush();
  expect(view.get(fresh).stale).toBe(false);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(old.image!.url);
  view.sync(new Map());
});

it('requests one repair on same-revision corruption and keeps the last image for manual retry',async()=>{
  const {view,read,sync,repair}=setup();
  view.request(work);await flush();
  const old=view.get(work).image;
  const damaged={...work,thumbnailToken:'2'};
  sync(damaged);
  read.mockResolvedValueOnce(blob(4096));
  decode.mockRejectedValueOnce(new Error('Bad PNG'));
  view.request(damaged);await flush();view.request(damaged);
  expect(read.mock.calls.map(call=>call[2])).toEqual(['tiny','card','card','large']);
  expect(decode).toHaveBeenCalledTimes(3);
  expect(repair.mock.calls.filter(call=>call[1]==='broken')).toHaveLength(1);
  expect(view.get(damaged).image).toBe(old);
  await vi.advanceTimersByTimeAsync(30000);
  expect(view.get(damaged).state).toBe('failed');
  const fixed={...work,thumbnailToken:'3'};
  sync(fixed);view.request(fixed);await flush();
  expect(view.get(fixed).state).toBe('ready');
  expect(view.get(fixed).image).not.toBe(old);
  view.sync(new Map());
});

it('ignores a superseded response even for the same document revision',async()=>{
  const {view,read,sync}=setup();
  let release!:(image:Blob)=>void;
  read.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  view.request(work);
  const repaired={...work,thumbnailToken:'2'};
  sync(repaired);view.request(repaired);await flush();
  const image=view.get(repaired).image;
  release(blob());await flush();
  expect(view.get(repaired).image).toBe(image);
  expect(view.get(repaired).stale).toBe(false);
  view.sync(new Map());
});

it('does not retain the entire catalog or evict an on-screen card',async()=>{
  const {view}=setup();
  const list=Array.from({length:55},(_,index)=>({...work,documentId:'b'+index}));
  view.request(work);
  for(const item of list)view.request(item);
  await flush();
  expect(view.get(work).image).toBeDefined();
  expect(list.filter(w=>view.get(w).image)).toHaveLength(47);
  view.sync(new Map());
});

it('offers retry after a missing picture times out and clears its deadline on deletion',async()=>{
  const {view,read,repair,changed}=setup();
  const missing={...work,thumbnailRevision:null};
  view.request(missing);view.request(missing);
  expect(repair).toHaveBeenCalledTimes(1);expect(read).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30000);
  expect(view.get(missing).state).toBe('failed');
  view.status(id,'updating');
  view.sync(new Map());changed.mockClear();
  await vi.advanceTimersByTimeAsync(30000);
  expect(changed).not.toHaveBeenCalled();
});
