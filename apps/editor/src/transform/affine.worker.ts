import {inverseTransform,type Transform} from './geometry';

export type Tile={x:number;y:number;w:number;h:number};
export type Job={source:Uint8Array;crop:Tile;tile:Tile;width:number;height:number;settings:Transform};

// The crop includes one transparent pixel beyond the canvas on each
// relevant edge. Compute fractions in document coordinates before indexing
// the crop to preserve the rounding of the full-image sampler.
self.onmessage=({data}:MessageEvent<Job>)=>{
  const {source,crop,tile,width,height,settings}=data;
  const inverse=inverseTransform(settings,width,height);
  const out=new Uint8ClampedArray(tile.w*tile.h*4);
  for(let y=0;y<tile.h;y++)for(let x=0;x<tile.w;x++){
    const p=inverse(tile.x+x+.5,tile.y+y+.5);
    if(p.x<=-.5||p.y<=-.5||p.x>=width+.5||p.y>=height+.5)continue;
    const l=Math.floor(p.x-.5),j=Math.floor(p.y-.5);
    const fx=p.x-l-.5,fy=p.y-j-.5,i=(y*tile.w+x)*4;
    const a=((j-crop.y)*crop.w+l-crop.x)*4,b=a+4,c=a+crop.w*4,d=c+4;
    const aa=source[a+3]!/255,ab=source[b+3]!/255,ac=source[c+3]!/255,ad=source[d+3]!/255;
    const alpha=(aa*(1-fx)+ab*fx)*(1-fy)+(ac*(1-fx)+ad*fx)*fy;
    if(alpha<=0)continue;
    for(let k=0;k<3;k++){
      out[i+k]=((source[a+k]!*aa*(1-fx)+source[b+k]!*ab*fx)*(1-fy)
        +(source[c+k]!*ac*(1-fx)+source[d+k]!*ad*fx)*fy)/alpha;
    }
    out[i+3]=alpha*255;
  }
  self.postMessage(out,{transfer:[out.buffer]});
};
