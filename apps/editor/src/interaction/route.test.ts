import {it,expect} from 'vitest';
import {interpretFill} from './route';
import {fillMask} from '../fill/pixels';
import type {FillSettings} from '../fill/pixels';
import {fullSelection,invertSelection,boundsOfSelection} from '../selection/mask';
it('keeps tap tolerance relative to zoom and explicit mode ahead of geometry',()=>{
 const a={x:0,y:0},b={x:30,y:0},c={x:30,y:30},d={x:0,y:30};
 expect(interpretFill([a,b],'auto',.1)).toBe('single');
 expect(interpretFill([a,b,a,a],'auto')).toBe('cross');
 expect(interpretFill([a,b,c,d,a],'auto')).toBe('loop');
 expect(interpretFill([a,b,c,d,a],'single')).toBe('single');
});
it('crossing adds a disconnected area on the same source, excluding the boundary',()=>{
 const source=new Uint8Array(7*5*4);
 for(let y=0;y<5;y++)source[(7*y+3)*4+3]=255;
 const options:FillSettings={method:'color',contiguous:true,closedOnly:false,tolerance:0,gap:0,opacity:1,color:'#123456',erase:false};
 const points=[{x:1,y:2},{x:5,y:2}];
 const mask=(n:number)=>fillMask(source,7,5,options,points.slice(0,n),null,null).alpha;
 expect([...mask(1).slice(0,7)]).toEqual([255,255,255,0,0,0,0]);
 expect([...mask(2).slice(0,7)]).toEqual([255,255,255,0,255,255,255]);
});
it('full selection inverts to an empty but present mask, including partial coverage',()=>{
 const mask=invertSelection(fullSelection(4,2));
 expect(boundsOfSelection(mask)).toBeNull();
 expect([...mask.alpha]).toEqual(Array(8).fill(0));
 mask.alpha[3]=36;
 expect(invertSelection(mask).alpha[3]).toBe(219);
});
it('recognizes a near loop and an overshoot without treating a U or retrace as closed',()=>{
 const p=[{x:0,y:0},{x:195,y:0},{x:195,y:185},{x:0,y:185}];
 for(const zoom of [.3,1,6]){
  expect(interpretFill([...p,{x:0,y:60}],'auto',zoom)).toBe('loop');
  expect(interpretFill([...p,{x:0,y:-115}],'auto',zoom)).toBe('loop');
  expect(interpretFill(p,'auto',zoom)).toBe('cross');
  expect(interpretFill([...p,p[0]!],'cross',zoom)).toBe('cross');
  expect(interpretFill([{x:0,y:0},{x:110,y:1},{x:80,y:1},{x:1,y:0}],'auto',zoom)).toBe('cross');
 }
});
it('counts opposite-winding lobes at a crossing, vertex or start and fills both colors',()=>{
 const points=[{x:10,y:10},{x:90,y:90},{x:90,y:10},{x:10,y:90},{x:10,y:10}];
 const center={x:50,y:50};
 const src=new Uint8Array(100*100*4);
 for(let y=0;y<100;y++)for(let x=50;x<100;x++)src[(100*y+x)*4+3]=255;
 for(const path of [points,[center,points[1]!,points[2]!,center,points[3]!,points[0]!,center],points.slice().reverse()]){
  expect(interpretFill(path,'auto')).toBe('loop');
  expect(interpretFill(path,'cross')).toBe('cross');
  const s:FillSettings={method:'color',colorGesture:'loop',tolerance:0,gap:0,opacity:1,color:'#123456',erase:false,contiguous:true,closedOnly:false};
  const {alpha}=fillMask(src,100,100,s,path,null,null);
  expect([alpha[5020],alpha[5080],alpha[2050],alpha[8050]]).toEqual([255,255,0,0]);
 }
});
