import {afterEach,describe,expect,it,vi} from 'vitest';
import {combineSelection,brushSelection,boundsOfSelection,rasterizeSelection,type MaskData} from './mask';
import {snapMagneticPoint} from './magnetic';

const mask=(width:number,height:number,values:number[]):MaskData=>({
  width,height,alpha:Uint8Array.from(values)
});

describe('C06 empty-selection combination safety',()=>{
  it('does not create selected pixels when subtracting from no selection (C06-003)',()=>{
    const proposed=mask(3,2,[0,255,0,255,128,0]);
    const result=combineSelection(null,proposed,'subtract');
    expect(Array.from(result.alpha)).toEqual([0,0,0,0,0,0]);
    expect(Array.from(proposed.alpha)).toEqual([0,255,0,255,128,0]);
  });
  it('does not select an intersection with no prior mask',()=>{
    const result=combineSelection(null,mask(2,2,[255,0,128,0]),'intersect');
    expect(boundsOfSelection(result)).toBeNull();
  });
  it('preserves adding and replacing without a prior mask',()=>{
    const proposed=mask(2,2,[255,0,128,0]);
    expect(combineSelection(null,proposed,'add')).toBe(proposed);
    expect(combineSelection(null,proposed,'replace')).toBe(proposed);
  });
  it('subtracts correctly when a mask exists',()=>{
    const result=combineSelection(mask(2,1,[255,128]),mask(2,1,[128,255]),'subtract');
    expect(Array.from(result.alpha)).toEqual([127,0]);
  });
  it('removes the overlap while keeping both selections outside it',()=>{
    const left=mask(4,1,[255,255,0,20]),right=mask(4,1,[0,255,255,80]);
    expect([...combineSelection(left,right,'xor').alpha]).toEqual([255,0,255,60]);
    expect(combineSelection(null,right,'xor')).toBe(right);
  });
  it('keeps the exact alpha mask while calculating geometrical bounds (C06-004)',()=>{
    const polygon=rasterizeSelection({type:'polygon',points:[
      {x:0,y:0},{x:4,y:0},{x:0,y:4}
    ]},4,4);
    expect(polygon.alpha[0]).toBeGreaterThan(0);
    expect(polygon.alpha[3*4+3]).toBe(0);
    expect(boundsOfSelection(polygon)).not.toBeNull();
  });
});

describe('C06 selection brush quality',()=>{
  it('does not alter the source selection during a stroke',()=>{
    const original=mask(20,20,Array(400).fill(0));
    const result=brushSelection(original,[{x:10,y:10,pressure:1}],{
      size:9,opacity:1,hardness:1,mode:'add'
    });
    expect(original.alpha.every(value=>value===0)).toBe(true);
    expect(result.alpha[10*20+10]).toBeGreaterThan(0);
  });
});

describe('C06 off-canvas move is non-destructive',()=>{
  afterEach(()=>vi.unstubAllGlobals());
  it('rejects an off-canvas selected opaque pixel before deleting source (C06-008)',async()=>{
    const replies: Array<{ok:boolean;error?:string;pixels?:Uint8ClampedArray}>=[];
    const worker={onmessage:null as null|((event:{data:unknown})=>void),
      postMessage:(data:{ok:boolean;error?:string;pixels?:Uint8ClampedArray})=>{replies.push(data);}};
    vi.stubGlobal('self',worker);
    await import('./clipboard.worker');
    const source=new Uint8ClampedArray(4*4*4);
    source.set([80,40,20,255],0);
    const selection=new Uint8Array(16);
    selection[0]=255;
    worker.onmessage?.({data:{id:1,type:'move',width:4,height:4,image:source,mask:selection,dx:-1,dy:0}});
    expect(replies[0]?.ok).toBe(false);
    expect(replies[0]?.error).toMatch(/キャンバスの外/);
    expect(Array.from(source.slice(0,4))).toEqual([80,40,20,255]);
  });
  it('reuses transferred pixels and preserves overlapping feathered moves in both directions',async()=>{
    const replies:Array<{ok:boolean;pixels?:Uint8ClampedArray}>=[];
    const worker={onmessage:null as null|((event:{data:unknown})=>void),
      postMessage:(data:{ok:boolean;pixels?:Uint8ClampedArray})=>{replies.push(data);}};
    vi.stubGlobal('self',worker);
    vi.resetModules();
    await import('./clipboard.worker');
    const width=21,height=13;
    const pixels=Uint8ClampedArray.from({length:width*height*4},(_,i)=>i*113%256);
    const mask=new Uint8Array(width*height);
    for(let y=2;y<height-2;y++)for(let x=2;x<width-2;x++)mask[y*width+x]=x%2?255:y*41;
    // Include full groups of opaque pixels as well as feathered edges.
    for(let y=3;y<height-3;y++)for(let x=3;x<width-3;x++){
      pixels[(y*width+x)*4+3]=255;mask[y*width+x]=255;
    }
    const {maskImage,eraseMaskedPixels}=await import('./mask');
    const selected=maskImage(pixels,{width,height,alpha:mask});
    for(const [dx,dy] of [[2,0],[-2,0],[1,-2],[-1,2],[1,0],[-1,0]] as const){
      const image=pixels.slice(),expected=eraseMaskedPixels(pixels,{width,height,alpha:mask});
      for(let i=0;i<pixels.length;i+=4)if(selected[i+3]){
        const j=i+4*(dy*width+dx),a=selected[i+3]!/255,b=expected[j+3]!/255,total=a+b*(1-a);
        for(let k=0;k<3;k++)expected[j+k]=Math.round((selected[i+k]!*a+expected[j+k]!*b*(1-a))/total);
        expected[j+3]=Math.round(total*255);
      }
      worker.onmessage?.({data:{id:1,type:'move',width,height,image,mask,dx,dy}});
      const reply=replies.at(-1);
      expect(reply?.pixels).toBe(image);
      expect(image).toEqual(expected);
    }
  });
  it('matches the scalar mask at full, empty and feathered runs, including hidden RGB and unaligned views',async()=>{
    const worker={onmessage:null as null|((event:{data:unknown})=>void),postMessage:vi.fn()};
    vi.stubGlobal('self',worker);vi.resetModules();
    await import('./clipboard.worker');
    const {maskImage,eraseMaskedPixels}=await import('./mask');
    for(const offset of [0,1]){
      const width=19,height=3;
      const mask=new Uint8Array(width*height+offset).subarray(offset);
      const src=new Uint8ClampedArray(mask.length*4+offset).subarray(offset);
      for(let p=0;p<mask.length;p++){
        mask[p]=p<17?255:p<39?0:p*13%256;
        src.set([p,65,45,p%5?p*53%256:0],p*4);
      }
      for(const type of ['copy','cut']){
        const buffer=new Uint8ClampedArray(src.length+offset),image=buffer.subarray(offset);
        image.set(src);
        const expected=(type==='copy'?maskImage:eraseMaskedPixels)(src,{width,height,alpha:mask});
        worker.onmessage?.({data:{id:1,type,width,height,image,mask}});
        expect(image).toEqual(expected);
      }
    }
  });
  it('allows transparent selected pixels to cross canvas bounds',async()=>{
    const replies: Array<{ok:boolean;pixels?:Uint8ClampedArray}>=[];
    const worker={onmessage:null as null|((event:{data:unknown})=>void),
      postMessage:(data:{ok:boolean;pixels?:Uint8ClampedArray})=>{replies.push(data);}};
    vi.stubGlobal('self',worker);
    vi.resetModules();
    await import('./clipboard.worker');
    const source=new Uint8ClampedArray(4*4*4);
    source.set([12,34,56,255],(1*4+1)*4);
    const selection=new Uint8Array(16);
    selection[0]=255;
    worker.onmessage?.({data:{id:2,type:'move',width:4,height:4,image:source,mask:selection,dx:-1,dy:0}});
    expect(replies[0]?.ok).toBe(true);
  });
});

describe('C06 magnetic selection',()=>{
  it('follows a nearby high-contrast edge (C06-010)',()=>{
    const width=32,height=32,pixels=new Uint8ClampedArray(width*height*4);
    // Transparent paper with one vertical, opaque black line.
    for(let y=0;y<height;y++)pixels[(y*width+15)*4+3]=255;
    const point=snapMagneticPoint(pixels,width,height,{x:12,y:17},null,8);
    expect(point.x).toBeGreaterThan(12);
    expect(point.x).toBeLessThan(18);
    expect(point.y).toBeGreaterThan(10);
    expect(point.y).toBeLessThan(24);
  });
  it('retains the input position when no contrasting edge is present',()=>{
    const pixels=new Uint8ClampedArray(20*20*4);
    const original={x:8.3,y:9.6};
    expect(snapMagneticPoint(pixels,20,20,original,null,8)).toEqual(original);
  });
});
