import {beforeAll,describe,it,expect,vi} from 'vitest';
import {canRecover,coveredWriters,shouldReview} from './recoveryStatus';

const previous={writerEpochId:'B',revisionId:'stroke-2',protectedThrough:'2'};
const work={documentId:'doc',writerEpochId:'C',revisionId:'stroke-2',protectedThrough:'0',previous,updatedAt:100,openedAt:200};
const candidate={documentId:'doc',writerEpochId:'B',headRevisionId:'stroke-2',protectedThrough:'2',updatedAt:300};

describe('Continue after a normal save and reopen',()=>{
  it('ignores a duplicate even if an older writer touched its cache after the last edit',()=>{
    expect(shouldReview(candidate,work)).toBe(false);
    expect(shouldReview({...candidate,writerEpochId:'legacy'},work)).toBe(false);
    expect(shouldReview({documentId:'doc',protectedThrough:'2',writerEpochId:'legacy',updatedAt:190},work)).toBe(false);
  });
  it('walks the selected parent path across empty writers, excluding abandoned branches and stopping at cycles',()=>{
    const first={writerEpochId:'A',revisionId:'stroke-1',protectedThrough:'1'};
    const saved=coveredWriters(work,new Map([['B',first],['A',previous],['unrelated',first]]));
    expect([...saved.keys()]).toEqual(['C','B','A']);
    const old={...candidate,writerEpochId:'A',headRevisionId:'stroke-1',protectedThrough:'1',covered:saved.get('A')!};
    expect(shouldReview(old,work)).toBe(false);
    expect(shouldReview({...old,updatedAt:50,protectedThrough:'2'},work)).toBe(true);
  });
  it('preserves an interrupted commit newer than the published count even when the marker and timestamp are stale',()=>{
    expect(shouldReview({...candidate,protectedThrough:'3',updatedAt:50},work)).toBe(true);
    expect(shouldReview({...candidate,writerEpochId:'C',protectedThrough:'1',updatedAt:0},work)).toBe(true);
    expect(shouldReview({...candidate,protectedThrough:'1'},work)).toBe(false);
  });
  it('distinguishes an unpublished Undo from an empty writer',()=>{
    const point={...candidate,protectedThrough:'0',writerEpochId:'C',headRevisionId:'undo'};
    expect(canRecover(point)).toBe(true);
    expect(shouldReview(point,work)).toBe(true);
    expect(shouldReview(point,{...work,revisionId:'undo'})).toBe(false);
    expect(canRecover({protectedThrough:'0'})).toBe(false);
    expect(canRecover({protectedThrough:'bad',headRevisionId:'undo'})).toBe(false);
  });
  it('retains unpublished Undo, other writers, and uncatalogued art',()=>{
    expect(shouldReview({...candidate,headRevisionId:'undo',updatedAt:150},work)).toBe(true);
    expect(shouldReview({...candidate,writerEpochId:'D',headRevisionId:'new'},work)).toBe(true);
    expect(shouldReview({...candidate,writerEpochId:'D',headRevisionId:'old',updatedAt:90},work)).toBe(false);
    expect(shouldReview(candidate,undefined)).toBe(true);
    expect(shouldReview({...candidate,documentId:'other'},work)).toBe(false);
    expect(shouldReview({...candidate,headRevisionId:'undo'},{...work,previous:{...previous,protectedThrough:'invalid'}})).toBe(true);
  });
});

let worker:typeof import('./persistence.worker');
beforeAll(async()=>{vi.stubGlobal('self',{postMessage(){}});worker=await import('./persistence.worker');});
describe('recovery inventory',()=>{
  const file=(n:number)=>String(n).padStart(20,'0')+'.frame';
  it('uses two probes instead of enumerating long, already published journals',async()=>{
    const entries=vi.fn(async()=>[]),exists=vi.fn(async(path:string)=>path==='log/commits/'+file(10000));
    expect(await worker.recoveryCount({exists,entries},'log','10000')).toBe(10000n);
    expect(exists).toHaveBeenCalledTimes(2);
    expect(entries).not.toHaveBeenCalled();
  });
  it('finds additional frames up to the first gap after a crash or with a missing tip',async()=>{
    const files=[1,2,3,5].map(n=>({kind:'file' as const,name:file(n)}));
    const store={entries:async()=>files,exists:async(path:string)=>files.some(entry=>path.endsWith(entry.name))};
    for(const old of ['2','6','invalid',undefined])expect(await worker.recoveryCount(store,'log',old)).toBe(3n);
  });
  it('keeps Undo and old markers but ignores a stale marker when an extra commit is verified',async()=>{
    const revisionId=crypto.randomUUID(),session={path:'log'};
    async function marker(protectedThrough?:string,redoIds?:string[]){
      const bytes=new TextEncoder().encode(JSON.stringify({version:1,revisionId,protectedThrough,redoIds}));
      const data=new Uint8Array(12+bytes.length+32);
      data.set(new TextEncoder().encode('ILJRNL01'));
      new DataView(data.buffer).setUint32(8,bytes.length,true);
      data.set(bytes,12);data.set(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),12+bytes.length);
      return {get:async(path:string)=>path==='log/head.frame'?data:null};
    }
    expect(await worker.readRecoverySelection(await marker('2'),session,2n)).toEqual({revisionId});
    expect(await worker.readRecoverySelection(await marker(),session,2n)).toEqual({revisionId});
    const redoIds=[crypto.randomUUID()];
    expect(await worker.readRecoverySelection(await marker('0',redoIds),session,0n)).toEqual({revisionId,redoIds});
    expect(await worker.readRecoverySelection(await marker('2'),session,3n)).toBeUndefined();
    expect(await worker.readRecoverySelection(await marker('3',redoIds),session,2n)).toBeUndefined();
    expect(await worker.readRecoverySelection({get:async()=>new Uint8Array(16)},session,2n)).toBeUndefined();
  });
});
