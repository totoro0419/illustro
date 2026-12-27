import {expect,it} from 'vitest';
import {mappedDetails,moveSelection} from './affineDetails';
import {initialTransform,inverseTransform,transformRaster} from './geometry';
import {gridMesh} from './mesh';
import {alphaBounds,rectCorners} from './quadrilateral';
import {resampleAffine} from './resample';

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
