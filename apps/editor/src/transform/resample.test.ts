import {expect,it} from 'vitest';
import {mappedDetails,moveSelection} from './affineDetails';
import {initialTransform,inverseTransform,transformRaster} from './geometry';
import {gridMesh} from './mesh';
import {alphaBounds,rectCorners} from './quadrilateral';
import {renderBlocks,renderLiquifyBlocks,resampleAffine} from './resample';

it('keeps every byte across solid, opaque and translucent blocks and worker crop borders',()=>{
  const width=593,height=543,source=new Uint8Array(width*height*4).fill(179);
  for(let y=0;y<height;y++)for(let x=183;x<width;x++){
    const i=(y*width+x)*4;
    source[i]=x*41+y;source[i+1]=y*11-x;source[i+2]=x^y;
    source[i+3]=x<380?255:x*y;
  }
  source[(96*width+35)*4+1]=39;
  const reference=new Uint8Array(source.length+1).subarray(1);reference.set(source);
  const pose={...initialTransform,cx:297,cy:271,sx:-.91,sy:.94,shear:.13,angle:7.2};
  const expected=transformRaster(reference,width,height,pose);
  expect(transformRaster(source,width,height,pose).every((v,i)=>v===expected[i])).toBe(true);
  const tile={x:0,y:0,w:width>>1,h:height>>1};
  const inverse=inverseTransform(pose,width,height);
  const corners=rectCorners({x:0,y:0,width:tile.w,height:tile.h}).map(p=>inverse(p.x,p.y));
  const crop={x:Math.floor(Math.min(...corners.map(p=>p.x)))-2,y:-1,w:0,h:height+2};
  crop.w=width+1-crop.x;
  const piece=new Uint8Array(crop.w*crop.h*4);
  for(let y=0;y<height;y++)piece.set(source.subarray((y*width+crop.x)*4,(y+1)*width*4),(y+1)*crop.w*4);
  const result=resampleAffine(piece,new Uint8ClampedArray(tile.w*tile.h*4),width,height,inverse,pose,tile,crop);
  for(let y=0;y<tile.h;y++)expect(result.subarray(y*tile.w*4,(y+1)*tile.w*4)
    .every((v,i)=>v===expected[y*width*4+i])).toBe(true);
});

it('shares the inverse pass with the selection outline and line centers without losing stationary ink',()=>{
  const width=57,height=39,bounds={x:8,y:6,width:33,height:27};
  const controls=gridMesh(bounds),corners=rectCorners(bounds);
  const mesh={bounds,controls:{...controls,points:controls.points.map((p,i)=>({...p,x:i===4?p.x+2:p.x}))}};
  const quadrilateral={bounds,corners:[{x:11,y:2},corners[1],corners[2],corners[3]] as const};
  const alpha=Uint8Array.from({length:width*height},(_,i)=>i*59%256),mask={width,height,alpha};
  const path=Uint32Array.from(Array.from(alpha.keys()).filter(i=>i%7===1));
  const src=new Uint8Array(width*height*4);
  for(const p of path)src[p*4+3]=255;
  for(const mode of ['projective','mesh-grid'] as const)for(const interpolation of ['nearest','bilinear'] as const)
    for(const selection of [mask,null]){
      const pose={...initialTransform,mode,mesh,quadrilateral,interpolation};
      const details=mappedDetails(width,height,pose,path,selection,mask);
      const pixels=transformRaster(src,width,height,pose,selection,width,height,false,undefined,details.sample);
      expect(details.moved).toEqual(moveSelection(mask,pose));
      expect([...details.centers()!]).toEqual(Array.from(alpha.keys()).filter(i=>pixels[i*4+3]!>=64));
    }
});

it('detects bottom coverage after both sides are known',()=>{
  const src=new Uint8Array(19*13*4);
  expect(alphaBounds(src,19,13)).toBeNull();
  for(const i of [38,56,198])src[4*i+3]=1;
  expect(alphaBounds(src,19,13)).toEqual({x:0,y:2,width:19,height:9});
});

it('preserves fractional triangle boundaries, projective clipping and half-byte ties on reduced and full frames',()=>{
  const width=163,height=137,bounds={x:4,y:5,width:151,height:121};
  const grid=gridMesh(bounds,7,7);
  const controls={...grid,points:grid.points.map((p,i)=>({...p,x:p.x+Math.sin(i)*2,y:p.y+Math.cos(i)*3}))};
  const quadrilateral={bounds,corners:[{x:16,y:2},{x:149,y:8},{x:161,y:132},{x:3,y:120}] as const};
  const pixels=Uint8Array.from({length:width*height*4},(_,i)=>i%4===3&&i<17000?255:(i*53^(i>>7))%256);
  const reference=new Uint8Array(pixels.length+1).subarray(1);reference.set(pixels);
  for(const mode of ['affine','projective','mesh-grid'] as const)for(const interpolation of ['nearest','bilinear'] as const){
    const pose={...initialTransform,mode,interpolation,mesh:{bounds,controls},quadrilateral,dx:.5,dy:.25};
    for(const [w,h] of [[width,height],[109,77]] as const){
      const expected=transformRaster(reference,width,height,pose,null,w,h);
      const actual=transformRaster(pixels,width,height,pose,null,w,h);
      expect(actual.every((v,i)=>v===expected[i])).toBe(true);
    }
  }
});

it('keeps untouched regions between separated liquify dabs, including cached previews and protected edges',()=>{
  const width=257,height=159,src=Uint8Array.from({length:width*height*4},(_,i)=>i*41%256);
  const unaligned=new Uint8Array(src.length+1).subarray(1);unaligned.set(src);
  const points=[{x:11.2,y:22,pressure:.75},{x:28,y:30.5,pressure:.8},{x:222.5,y:154,pressure:1}];
  const liquify=([
    'push','expand','twist','protect','unprotect','restore'
  ] as const).map((mode,i)=>({mode,points,radius:23-i,strength:.68}));
  for(const interpolation of ['nearest','bilinear'] as const){
    const pose={...initialTransform,mode:'liquify' as const,interpolation,liquify};
    const expected=transformRaster(unaligned,width,height,pose);
    expect(transformRaster(src,width,height,pose).every((v,i)=>v===expected[i])).toBe(true);
    const base=transformRaster(src,width,height,{...pose,liquify:[]},null,157,101);
    const preview=transformRaster(unaligned,width,height,pose,null,157,101);
    const reused=transformRaster(src,width,height,pose,null,157,101,false,base);
    expect(reused.every((v,i)=>v===preview[i])).toBe(true);
  }
});

it('renders worker-sized blocks at their exact global coordinates including fractional edges and transparent padding',()=>{
  const width=509,height=311,bounds={x:0,y:0,width,height};
  const grid=gridMesh(bounds,6,6);
  const controls={...grid,points:grid.points.map((p,i)=>({...p,x:p.x+Math.sin(i)*3,y:p.y+Math.cos(i)*5}))};
  const quadrilateral={bounds,corners:[{x:12,y:2},{x:458,y:18},{x:507,y:289},{x:3,y:299}] as const};
  const pixels=Uint8Array.from({length:width*height*4},(_,i)=>i%4===3&&i<17000?255:(i*53^(i>>7))%256);
  const reference=new Uint8Array(pixels.length+1).subarray(1);reference.set(pixels);
  for(const mode of ['affine','projective','mesh-grid'] as const){
    const pose={...initialTransform,mode,mesh:{bounds,controls},quadrilateral,angle:5.5,sx:.85,dx:.5,dy:.25};
    const expected=transformRaster(reference,width,height,pose);
    const inverse=inverseTransform(pose,width,height);
    const blocks=renderBlocks(pixels,width,height,pose,inverse,{x:0,y:0,w:width,h:height});
    expect(blocks).toHaveLength(4);
    blocks.forEach((bytes,index)=>{
      const x0=index%2*256,y0=(index>>1)*256;
      expect(bytes.every((v,i)=>{
        const x=x0*4+i%1024,y=y0+(i>>10);
        return v===(x<width*4&&y<height?expected[y*width*4+x]:0);
      })).toBe(true);
    });
  }
});

it('uses the exact interior weights for opaque worker crops and retains alpha at fractional document edges',()=>{
  const width=301,height=281,bounds={x:0,y:0,width,height};
  const mesh={bounds,controls:gridMesh(bounds,7,7)};
  const corners=[{x:-11,y:1},{x:289,y:-2},{x:315,y:277},{x:2,y:287}] as const;
  const pixels=Uint8Array.from({length:width*height*4},(_,i)=>i%4===3?255:(i*23^(i>>5))%256);
  const reference=new Uint8Array(pixels.length+1).subarray(1);reference.set(pixels);
  const crop={x:-1,y:-1,w:width+2,h:height+2};
  const padded=new Uint8Array(crop.w*crop.h*4);
  for(let y=0;y<height;y++)padded.set(pixels.subarray(y*width*4,(y+1)*width*4),((y+1)*crop.w+1)*4);
  const tile={x:0,y:0,w:width,h:height};
  for(const mode of ['affine','mesh-grid','projective'] as const){
    const pose={...initialTransform,mode,mesh,quadrilateral:{bounds,corners},angle:-2.5,sx:.935,dx:.5,dy:.25};
    const expected=transformRaster(reference,width,height,pose);
    const result=renderBlocks(padded,width,height,pose,inverseTransform(pose,width,height),tile,crop);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const offset=((y%256)*256+x%256)*4,block=result[(y>>8)*2+(x>>8)]!;
      for(let c=0;c<4;c++)if(block[offset+c]!==expected[(y*width+x)*4+c])throw Error(mode+' '+x+','+y);
    }
  }
});

it('writes independent warp blocks without changing the order of paint, restore and protection passes',()=>{
  const width=527,height=271;
  const input=Uint8Array.from({length:width*height*4},(_,i)=>i%4===3&&i%20===3?0:(i*97^(i>>6))%256);
  const reference=new Uint8Array(input.length+1).subarray(1);reference.set(input);
  const points=[{x:246.9,y:240.7,pressure:1},{x:254,y:251,pressure:.9},{x:289,y:274,pressure:.6},
    {x:493,y:98,pressure:.8},{x:519,y:78,pressure:.5}];
  const strokes=(['expand','protect','twist','unprotect','push','pinch','restore','push'] as const)
    .map((mode,i)=>({mode,points,radius:51-i,strength:.79}));
  for(const liquify of [[],strokes]){
    const pose={...initialTransform,mode:'liquify' as const,liquify};
    const expected=transformRaster(reference,width,height,pose);
    const {blocks}=renderLiquifyBlocks(input,width,height,pose);
    expect(blocks).toHaveLength(6);
    blocks.forEach((bytes,index)=>{
      expect(bytes.buffer).not.toBe(input.buffer);
      const x0=index%3*256,y0=Math.floor(index/3)*256;
      expect(bytes.every((v,i)=>{
        const x=x0*4+i%1024,y=y0+(i>>10);
        return v===(x<width*4&&y<height?expected[y*width*4+x]:0);
      })).toBe(true);
    });
    expect(input.every((v,i)=>v===reference[i])).toBe(true);
  }
});

it('retains subpixel precision in cropped strip moves and scales, including repeated and skipped source rows',()=>{
  const width=273,height=597;
  const tile={x:0,y:256,w:width,h:height-256};
  for(const opaque of [false,true]){
    const src=Uint8Array.from({length:width*height*4},(_,i)=>i%4===3&&opaque?255:(i*29^(i>>6))&255);
    const reference=new Uint8Array(src.length+1).subarray(1);reference.set(src);
    for(const changes of [
      {dx:-.5,dy:15.5},{dx:7.125,dy:-.0625,sx:.897,sy:1.17},{dx:.01,dy:-2.6,sx:1.25,sy:.81}
    ]){
      const pose={...initialTransform,cx:width/2,cy:height/2,...changes};
      const inverse=inverseTransform(pose,width,height);
      const y0=Math.max(0,Math.floor(inverse(0,tile.y).y)-2);
      const crop={x:0,y:y0,w:width,h:height-y0};
      const result=renderBlocks(src.subarray(y0*width*4),width,height,pose,inverse,tile,crop);
      const expected=transformRaster(reference,width,height,pose);
      expect(result).toHaveLength(4);
      result.forEach((bytes,index)=>{
        expect(bytes.buffer).not.toBe(src.buffer);
        const x0=(index%2)*256,y0=tile.y+(index>>1)*256;
        expect(bytes.every((v,i)=>{
          const x=x0*4+i%1024,y=y0+(i>>10);
          return v===(x<width*4&&y<height?expected[y*width*4+x]:0);
        })).toBe(true);
      });
    }
    expect(src.every((v,i)=>v===reference[i])).toBe(true);
  }
});

it('accepts unpadded document edges but rejects missing interpolation neighbours inside a mapped crop',()=>{
  const width=37,height=41,bounds={x:0,y:0,width,height};
  const pose={...initialTransform,mode:'mesh-grid' as const,mesh:{bounds,controls:gridMesh(bounds)}};
  const inverse=inverseTransform(pose,width,height),tile={x:0,y:0,w:width,h:height};
  for(const alpha of [255,157]){
    const src=Uint8Array.from({length:width*height*4},(_,i)=>i%4===3?alpha:i*71);
    const result=renderBlocks(src,width,height,pose,inverse,tile,tile);
    expect(result[0]!.every((v,i)=>{
      const x=i%1024,y=i>>10;
      return v===(x<width*4&&y<height?src[y*width*4+x]:0);
    })).toBe(true);
    const badCrop={...tile,h:height-1};
    expect(()=>renderBlocks(src.subarray(0,-width*4),width,height,pose,inverse,tile,badCrop))
      .toThrow('読み取り範囲');
  }
});

it('keeps hidden edge colours when transposing aligned quarter turns into canonical blocks',()=>{
  const n=269,tile={x:0,y:0,w:n,h:n},pixels=new Uint8Array(n*n*4);
  for(let i=0;i<n*n;i++){
    const p=i*4;
    pixels[p]=i*37;pixels[p+1]=i*7;pixels[p+2]=i>>3;
    pixels[p+3]=i%11<4?0:i%5===0?255:i*17;
  }
  for(const angle of [90,-90,180,270]){
    const pose={...initialTransform,cx:n/2,cy:n/2,angle,sx:angle<0?-1:1,sy:angle>90?-1:1};
    const expected=transformRaster(pixels,n,n,pose);
    const blocks=renderBlocks(pixels,n,n,pose,inverseTransform(pose,n,n),tile);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const block=blocks[(y>>8)*2+(x>>8)]!,q=((y&255)*256+(x&255))*4;
      for(let k=0;k<4;k++)if(block[q+k]!==expected[(y*n+x)*4+k])throw Error(angle+'° at '+x+','+y);
    }
  }
});
