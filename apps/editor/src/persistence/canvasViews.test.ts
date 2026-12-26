import {expect,it,vi} from 'vitest';
import {canvasViews} from './canvasViews';
it('keeps the last view of each work and releases the deferred write on flush',()=>{
  vi.useFakeTimers();
  try{
    let text='[]';
    const views=canvasViews(()=>({getItem:()=>text,setItem:(_,v)=>{text=v;}}));
    const view={zoom:1,rotation:0,panX:0,panY:0,flipX:false,flipY:false,seamless:false,repeatRadius:0,
      cssWidth:10,cssHeight:10,documentWidth:10,documentHeight:10,reference:false};
    views.schedule('A',view);views.schedule('A',{...view,zoom:2});views.schedule('B',view);
    views.flush();
    expect(views.read('A')?.zoom).toBe(2);expect(views.read('B')?.zoom).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  }finally{vi.useRealTimers();}
});
