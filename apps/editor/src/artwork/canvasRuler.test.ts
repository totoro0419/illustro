import {expect,it,vi} from 'vitest';
import {CanvasView} from '../canvasView';
import {CanvasRuler} from './canvasRuler';

it('releases the original ruler capture once on teardown even if the viewport was replaced',()=>{
  const releasePointerCapture=vi.fn(),commit=vi.fn(),cancelled=vi.fn();
  let view:CanvasView|null=null;
  let viewport={
    getBoundingClientRect:()=>({left:10,top:20}),
    hasPointerCapture:()=>true,setPointerCapture(){},releasePointerCapture
  } as unknown as HTMLElement;
  const ruler=new CanvasRuler({view:()=>view,viewport:()=>viewport,dimensions:()=>({width:100,height:100}),
    drawing:()=>false,ellipse:()=>undefined,blocked:()=>false,commit,cancelled});
  const origin={x:50,y:50};
  ruler.setArtworkGuides([{id:'test',name:'定規',kind:'straight',origin,angle:0,vanishing:[origin,origin],
    rx:100,ry:70,spacing:30,strength:1,range:24,enabled:true,locked:false,applyEraser:false,activeAxis:0}]);
  view=new CanvasView(100,100);
  view.resize(100,100);
  const e={button:0,clientX:60,clientY:70,pointerId:9,preventDefault(){}} as PointerEvent;
  expect(ruler.begin(e,false)).toBe(false);
  expect(ruler.begin(e,true)).toBe(true);
  expect(ruler.dragging).toBe(true);
  viewport={} as HTMLElement;
  ruler.dispose();
  ruler.cancel();
  expect(ruler.dragging).toBe(false);
  expect(ruler.move(e,true)).toBe(false);
  expect(releasePointerCapture).toHaveBeenCalledExactlyOnceWith(9);
  expect(commit).not.toHaveBeenCalled();
  expect(cancelled).not.toHaveBeenCalled();
});
