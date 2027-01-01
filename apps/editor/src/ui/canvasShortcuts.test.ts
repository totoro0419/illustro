import {afterEach,expect,it,vi} from 'vitest';
import {temporaryTools} from './canvasShortcuts';

function setup(){
  const drawing={inputActive:false,samplingColor:false,brushId:'pen',brushSize:12,brushes:[{id:'pen'}]};
  const host={
    drawing:drawing as unknown as Parameters<typeof temporaryTools>[0]['drawing'],
    ready:true,selected:'brush' as 'brush'|'eraser'|'eyedropper',activeTool:'smudge',wetTool:'oil',
    activateEyedropper:vi.fn(),restoreDrawingTool:vi.fn(),restoreBrush:vi.fn(),
    startEraser:vi.fn(()=>{host.selected='eraser';host.activeTool='';host.wetTool='';}),
  };
  const event={preventDefault:vi.fn()} as unknown as KeyboardEvent;
  return {drawing,host,event,keys:temporaryTools(host)};
}

afterEach(()=>vi.useRealTimers());

it('keeps the original brush through a stroke and coalesces blur with key release',()=>{
  vi.useFakeTimers();
  const {drawing,host,keys,event}=setup();
  keys.holdEraser(event);
  expect(host.startEraser).toHaveBeenCalledWith(12);
  drawing.inputActive=true;
  keys.releaseEraser();keys.releaseEraser();
  vi.advanceTimersByTime(64);
  expect(keys.originalBrush).toBe('pen');
  expect(vi.getTimerCount()).toBe(1);
  drawing.inputActive=false;
  vi.advanceTimersByTime(32);
  expect(host.restoreBrush.mock.calls).toEqual([['pen','oil']]);
  expect(keys.originalBrush).toBeNull();
});

it('invalidates the pending return on a work or preset switch, including a new hold',()=>{
  vi.useFakeTimers();
  const {drawing,host,keys,event}=setup();
  keys.holdEraser(event);drawing.inputActive=true;keys.releaseEraser();
  keys.reset();
  expect(vi.getTimerCount()).toBe(0);
  drawing.inputActive=false;host.selected='brush';
  keys.holdEraser(event);
  vi.advanceTimersByTime(100);
  expect(host.restoreBrush).not.toHaveBeenCalled();
  keys.releaseEraser();
  expect(host.restoreBrush.mock.calls).toEqual([['pen','']]);
});

it('defers Alt return until the active sample completes and consumes the target once',()=>{
  const {drawing,host,keys,event}=setup();
  keys.holdColor(event);keys.rememberSample();
  expect(keys.holdingColor).toBe(true);
  drawing.samplingColor=true;
  keys.releaseColor();
  expect(host.restoreDrawingTool).not.toHaveBeenCalled();
  expect(keys.holdingColor).toBe(false);
  expect(keys.releasedColor).toBe(true);
  expect(keys.takeSampleReturn()).toBe('oil');
  expect(keys.takeSampleReturn()).toBe('');
  expect(keys.releasedColor).toBe(false);
});
