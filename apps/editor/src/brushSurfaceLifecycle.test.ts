import {afterEach,expect,it,vi} from 'vitest';
import {BrushSurface} from './brushSurface';
import {EmptyStrokeError} from './strokeCommit';
import type {EditorController} from './controller';

afterEach(()=>vi.unstubAllGlobals());

function fixture(){
  vi.stubGlobal('location',{search:'',pathname:'/'});
  vi.stubGlobal('cancelAnimationFrame',vi.fn());
  vi.stubGlobal('window',{clearTimeout});
  const canvas={closest:()=>null,querySelector:()=>null} as unknown as HTMLCanvasElement;
  const controller={document:{root:{},head:'start'}} as unknown as EditorController;
  return new BrushSurface(canvas,controller,()=>{});
}

it.each(['canvas','selection','error'])('ignores empty strokes but reports commit failures (%s)',async(kind)=>{
  const surface=fixture(),status=vi.fn(),onCommitted=vi.fn(),discardUncommitted=vi.fn();
  const record={commands:[[50,50,4]]},target={width:64,height:64,baseRevision:'start'};
  const alpha=new Uint8Array(64*64);alpha[0]=255;
  const failure=kind==='error'?Error('描画先のレイヤーはロックされています。'):new EmptyStrokeError();
  const fail=vi.fn();
  Object.assign(surface,{
    status,onCommitted,target,pointer:1,pendingBranch:true,reservation:{target},
    strokeMask:kind==='selection'?{width:64,height:64,alpha}:null,
    renderer:{info:{backend:'canvas2d'},setSeamlessPreview(){}},
    session:{predictions(){},end:async()=>record,discardUncommitted},
    handoff:{release:async()=>{throw failure;},owns:()=>false,fail,pending:0},
  });
  surface['finishStroke']();
  await vi.waitFor(()=>expect(kind==='error'?fail:discardUncommitted).toHaveBeenCalledOnce());
  expect(onCommitted).not.toHaveBeenCalled();
  if(kind==='error'){
    expect(status).toHaveBeenCalledWith(expect.stringContaining(failure.message));
  }else{
    expect(surface['pendingBranch']).toBe(false);
    expect(status).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
  }
});

it('releases an unattached drawing host just once when initialization stops before session attachment',()=>{
  const surface=fixture(),destroy=vi.fn();
  Object.assign(surface,{renderer:{destroy}});
  surface.destroy();
  surface.destroy();
  expect(surface.abort.signal.aborted).toBe(true);
  expect(destroy).toHaveBeenCalledOnce();
});

it('leaves attached host ownership with the session even when a tool fails to close',()=>{
  const surface=fixture(),destroy=vi.fn(),end=vi.fn();
  Object.assign(surface,{renderer:{destroy},session:{destroy:end}});
  surface.setCanvasEditGesture({path:false,width:1,color:'black',complete(){},end(){throw Error('tool');}});
  expect(()=>surface.destroy()).toThrow('tool');
  expect(surface.abort.signal.aborted).toBe(true);
  expect(end).toHaveBeenCalledOnce();
  expect(destroy).not.toHaveBeenCalled();
});

it('closes the diagnostic bitmap even when preview readback fails',async()=>{
  const surface=fixture(),close=vi.fn();
  Object.defineProperty(surface,'displayDiagnostics',{value:{}});
  vi.stubGlobal('getComputedStyle',()=>({}));
  vi.stubGlobal('createImageBitmap',async()=>({close}));
  vi.stubGlobal('document',{createElement:()=>({getContext:()=>({drawImage(){throw Error('read');}})})});
  expect((await surface.inspectRendering()).gpuVisibleCanvasError).toContain('read');
  expect(close).toHaveBeenCalledOnce();
});
