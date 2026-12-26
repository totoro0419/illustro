import {expect,it} from 'vitest';
import {diagnostics} from './diagnostics';
it('bounds error categories and never includes arbitrary text or objects',()=>{
  const privateValue='private-name';
  const d=diagnostics(()=>({build:privateValue,tool:privateValue,backend:privateValue,
    saving:{pending:2},history:{},drawing:{invalid:privateValue as unknown as number}}));
  for(let i=0;i<100;i++)d.note('script');
  expect(d.report()).not.toContain(privateValue);
  expect(JSON.parse(d.report()).incidents).toHaveLength(16);
  expect(JSON.parse(d.report()).saving.pending).toBe(2);
});
it('isolates a broken reader and unavailable clipboard',async()=>{
  const d=diagnostics(()=>{throw Error('private');});
  expect(JSON.parse(d.report())).toEqual({unavailable:true});
  expect(await d.copy()).toBe(false);
});
