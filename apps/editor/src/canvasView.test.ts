import {describe,it,expect} from 'vitest';
import {CanvasView,parseSavedCanvasView,seamlessBounds} from './canvasView';
describe('M08 Canvas View',()=>{
 it('keeps document pixels independent of screen density',()=>{const v=new CanvasView(3000,2000);v.resize(900,600);expect(v.zoom).toBeCloseTo(.3);expect(v.documentWidth).toBe(3000);expect(v.uniform(2250,1500)[0]).toBe(2250);});
 it('round trips non-integer zoom, rotation, pan and dual flip',()=>{const v=new CanvasView(2560,1440);v.resize(789,531);v.pan(17.25,-33.5);v.setZoom(1.37);v.rotateAt(Math.PI/7,{x:90,y:247});v.toggleFlip('x');v.toggleFlip('y');const p={x:1321.25,y:735.75},q=v.document(v.screen(p));expect(q.x).toBeCloseTo(p.x,8);expect(q.y).toBeCloseTo(p.y,8);});
 it('holds the fingertip anchor through zoom and rotation',()=>{const v=new CanvasView(2048,1536);v.resize(700,530);const focus={x:183.25,y:77.75},before=v.document(focus);v.zoomAt(2.43,focus);v.rotateAt(.8,focus);const after=v.document(focus);expect(after.x).toBeCloseTo(before.x,8);expect(after.y).toBeCloseTo(before.y,8);});
 it('does not mutate artwork when fitting or flipping',()=>{const v=new CanvasView(512,384);v.resize(240,180);const before=v.documentWidth*v.documentHeight;v.toggleFlip('y');v.fit();expect(v.documentWidth*v.documentHeight).toBe(before);expect(v.flipY).toBe(true);});
 it('maps full-size document pixels sharply on integer device pixel grids',()=>{
  const v=new CanvasView(512,384);v.resize(800,600);v.setZoom(1);
  expect(v.uniform(1600,1200)[13]).toBe(1);
  v.setZoom(1.37);expect(v.uniform(1600,1200)[13]).toBe(0);
  v.setZoom(1);v.setRotation(Math.PI/6);expect(v.uniform(1600,1200)[13]).toBe(0);
 });
});

it('restores a document view after the viewport size becomes available',()=>{
 const saved={zoom:1.25,rotation:.5,panX:21,panY:-8,flipX:true,flipY:false,seamless:true};
 const state=parseSavedCanvasView(saved);
 expect(state).toEqual(saved);
 const view=new CanvasView(320,240);
 view.restore(state!);view.resize(800,600);
 expect(view.state).toMatchObject(saved);
 expect(parseSavedCanvasView({...saved,zoom:Infinity})).toBeNull();
});

it('restores a bounded repeat view without changing the tile dimensions',()=>{
 const view=new CanvasView(320,240);
 view.resize(800,600);
 view.seamless=true;view.repeatRadius=2;
 const saved=parseSavedCanvasView(view.state)!;
 const reopened=new CanvasView(320,240);
 reopened.restore(saved);
 expect(reopened.uniform(800,600)[12]).toBe(3);
 expect(seamlessBounds(320,240,reopened.state.repeatRadius)).toEqual({x:-640,y:-480,width:1600,height:1200});
 expect(parseSavedCanvasView({...saved,repeatRadius:5})).toBeNull();
 reopened.seamless=false;
 expect(reopened.uniform(800,600)[12]).toBe(0);
});

it('refits paper across phone rotation but keeps the working detail under the viewport center',()=>{
 const view=new CanvasView(640,640,.94);
 view.resize(922,688);view.reflow(390,672);
 expect(view.zoom).toBeCloseTo(390/640*.94);
 expect(view.screen({x:320,y:320})).toEqual({x:195,y:336});
 view.toggleFlip('x');view.setRotation(.41);
 view.zoomAt(3,{x:269,y:290});view.pan(11,7);
 const center=view.document({x:195,y:336}),scale=view.zoom;
 view.reflow(784,298);
 expect(view.document({x:392,y:149})).toEqual(center);
 expect(view.zoom).toBe(scale);
 expect(view.rotation).toBe(.41);
});

it('ignores desk offsets on the next screen change until a user actually pans',()=>{
 const view=new CanvasView(512,384,.94);
 view.resize(390,672);view.reflow(1222,688);
 view.resizeForDock(968,688,127,0);
 expect(view.panX).toBe(127);
 view.reflow(390,672);
 expect(view.zoom).toBeCloseTo(.94*390/512);
 expect(view.panX).toBe(0);
 view.reflow(1222,688);view.resizeForDock(968,688,127,0);
 view.pan(-27,0);
 view.reflow(390,672);expect(view.panX).toBe(100);
});
