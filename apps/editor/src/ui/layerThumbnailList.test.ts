import {afterEach,describe,expect,it,vi} from 'vitest';
import {EditorController} from '../controller';
import {LayerThumbnailList} from './layerThumbnailList';

const image={data:null,bounds:null};
function setup(){
  vi.useFakeTimers();
  const clearRect=vi.fn(),target={
    id:'studioLayerThumb',dataset:{thumbnailLayer:''},parentElement:{checkVisibility:()=>true},
    getContext:()=>({clearRect}),
  };
  vi.stubGlobal('window',{setTimeout,clearTimeout});
  vi.stubGlobal('document',{getElementById:()=>target});
  const list=new LayerThumbnailList([]);
  function show(editor:EditorController,read:()=>Promise<typeof image>){
    target.dataset.thumbnailLayer=editor.selectedLayerId;
    const {width,height}=editor.document.root;
    list.update({document:editor.document,width,height,layers:editor.layers,busy:()=>false,read});
  }
  return {list,show,clearRect};
}

describe('layer thumbnail reads across work switches',()=>{
  afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});

  it('starts a new work while the old reader is pending and ignores late completion',async()=>{
    const {show,clearRect,list}=setup();
    let release!:()=>void;
    const first=vi.fn(()=>new Promise<typeof image>(resolve=>{release=()=>resolve(image);}));
    const second=vi.fn(async()=>image);
    show(new EditorController(),first);
    await vi.advanceTimersByTimeAsync(32);
    expect(first).toHaveBeenCalledOnce();
    show(new EditorController(),second);
    await vi.advanceTimersByTimeAsync(32);
    expect(second).toHaveBeenCalledOnce();
    expect(clearRect).toHaveBeenCalledOnce();
    list.update(null);
    release();
    await vi.advanceTimersByTimeAsync(200);
    expect(clearRect).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not reread unchanged layers for a brief hidden panel',async()=>{
    const {show,list}=setup(),editor=new EditorController();
    const read=vi.fn(async()=>image);
    show(editor,read);
    await vi.advanceTimersByTimeAsync(32);
    list.update(null);
    show(editor,read);
    await vi.advanceTimersByTimeAsync(100);
    expect(read).toHaveBeenCalledOnce();
  });
});
