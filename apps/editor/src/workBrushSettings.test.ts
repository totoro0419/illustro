import {describe,expect,it} from 'vitest';
import {readWorkBrushSettings,saveWorkBrushSettings} from './workBrushSettings';

describe('work brush settings',()=>{
  it('keeps the selected brush and edited size separate for each work',()=>{
    const entries=new Map<string,string>();
    const storage={getItem:(key:string)=>entries.get(key)??null,setItem:(key:string,value:string)=>{entries.set(key,value);}};
    const roundPen={presetId:'foundation-round-pen',size:28};
    const gPen={presetId:'foundation-g-pen',size:16};
    saveWorkBrushSettings(storage,'work-a',roundPen);
    saveWorkBrushSettings(storage,'work-b',gPen);
    expect(readWorkBrushSettings(storage,'work-a')).toEqual(roundPen);
    expect(readWorkBrushSettings(storage,'work-b')).toEqual(gPen);
    expect(readWorkBrushSettings(storage,'old-work')).toBeNull();
  });

  it.each(['{','null','{"presetId":"","size":28}','{"presetId":"pen","size":"28"}','{"presetId":"pen","size":4097}'])(
    'ignores invalid local settings %s',
    value=>{
      expect(readWorkBrushSettings({getItem:()=>value,setItem:()=>{}},'work')).toBeNull();
    },
  );

  it('can open a work when browser storage is unavailable',()=>{
    const unavailable=()=>{throw new Error('Storage unavailable');};
    const storage={getItem:unavailable,setItem:unavailable};
    expect(()=>saveWorkBrushSettings(storage,'work',{presetId:'pen',size:28})).not.toThrow();
    expect(readWorkBrushSettings(storage,'work')).toBeNull();
  });
});

import {referenceBrushes} from '@illustro/brush-rt';
import {encodeWorkBrushState,workBrushSession,type WorkBrushState} from './workBrushSettings';
it('keeps newer work preferences across a transient quota failure and honors embedded file state',()=>{
  let fail=true;
  const data=new Map<string,string>();
  const session=workBrushSession({getItem:key=>data.get(key)??null,setItem(key,value){
    if(fail)throw Error('quota');data.set(key,value);
  }});
  const a:WorkBrushState={version:1,preset:referenceBrushes[0]!,commonStabilization:.1};
  const b={...a,commonStabilization:.8};
  session.save('A',a);session.save('A',b);session.flush();
  expect(session.pendingCount).toBe(1);
  expect(session.restore('A','library',encodeWorkBrushState(a)).state).toBe(b);
  expect(session.restore('A','file',encodeWorkBrushState(a)).state?.commonStabilization).toBe(.1);
  expect(session.restore('A','new').state).toBeNull();
  expect(session.draftsFor('A')).not.toBe(session.draftsFor('B'));
  fail=false;session.flush();expect(session.pendingCount).toBe(0);
  expect(JSON.parse([...data.values()][0]!).commonStabilization).toBe(.8);
});
