import {broad,prepareBroad} from './broad';
import {expect,it} from 'vitest';
import {WetDiffusion} from './diffusion';
import {wetPresets} from './presets';
import {paintWet,type Point,type WetSettings} from './paint';

function fixture(width:number,height:number,paint:(x:number,y:number)=>number[]){
  const area={x:0,y:0,width,height},pixels=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)pixels.set(paint(x,y),(y*width+x)*4);
  return {area,pixels};
}
function draw(destination:ReturnType<typeof fixture>,id:number,points:Point[],override:Partial<WetSettings>={}){
  return paintWet({destination,reference:null,selection:null,alphaLocked:false,points,offset:{x:0,y:0},
    settings:{...wetPresets[id-1]!.settings,color:[54,113,181],...override}}).pixels;
}

it('matches the direct premultiplied tent sum at edges, repeated positions, reversals and changed radii',()=>{
  const src=fixture(33,25,(x,y)=>[x*7,231-y*8,x+y,(x+y)%4?y*9:0]);
  const {area,pixels}=src;
  const filter=new WetDiffusion(()=>src);
  for(const [left,top,r] of [[0,0,4],[3,1,4],[4,2,4],[2,0,4],[19,15,3],[17,15,3],[12,8,1]] as const){
    filter.begin(left,left+14,top,top+10,r,left===2?-2:2,1,area,area);
    for(let y=top;y<top+10;y++){
      const row=filter.line(y);
      for(let x=left;x<left+14;x++){
        const sum=[0,0,0,0];
        let weight=0;
        for(let j=Math.max(0,y-r);j<=Math.min(y+r,area.height-1);j++)
          for(let i=Math.max(0,x-r);i<=Math.min(x+r,area.width-1);i++){
            const k=4*(j*area.width+i),w=(r+1-Math.abs(i-x))*(r+1-Math.abs(j-y)),a=pixels[k+3]!*w;
            weight+=w;
            for(let c=0;c<3;c++)sum[c]!+=pixels[k+c]!*a;
            sum[3]!+=a;
          }
        for(let c=0;c<4;c++)expect(row[filter.offset+4*(x-left)+c]).toBeCloseTo(sum[c]!/(weight*255),9);
      }
    }
  }
});

it('blurs a thin line into a single soft region, keeping its hue and opaque corner coverage',()=>{
  const src=fixture(150,120,x=>x>=73&&x<78?[23,83,180,255]:[255,0,0,0]);
  const out=draw(src,24,[{x:24,y:60},{x:136,y:60}],{size:96});
  let last=0;
  for(let x=53;x<=75;x++){
    const at=(60*150+x)*4,a=out[at+3]!;
    expect(a+1).toBeGreaterThanOrEqual(last);
    if(x>56)expect(a).toBeGreaterThan(0);
    if(a)expect([...out.slice(at,at+3)]).toEqual([23,83,180]);
    last=a;
  }
  const white=fixture(270,270,()=>[255,255,255,255]);
  const edge=draw(white,24,[{x:0,y:0},{x:135,y:135}],{size:256,diffusion:1});
  expect(edge.every(n=>n===255)).toBe(true);
});

it('moves pigment independently of the scan direction, leaving a stationary finger tap unchanged',()=>{
  const width=176;
  const row=(x:number)=>x<45||x>=width-45?[232,33,12,255]:[42,85,219,76];
  const src=fixture(width,48,row);
  for(const id of [21,22,23]){
    const start={x:16,y:24},end={x:width-16,y:24};
    const a=draw(src,id,[start,end],{size:32}),b=draw(src,id,[end,start],{size:32});
    expect(a.some((v,i)=>v!==src.pixels[i])).toBe(true);
    expect(a.every((v,i)=>v===b[i+4*(width-1-2*(Math.floor(i/4)%width))])).toBe(true);
    expect(draw(src,id,[{x:45,y:24}]).every((v,i)=>v===src.pixels[i])).toBe(true);
  }
});

it('respects zero pickup on oil and runs out of pigment at the rim of a water stroke',()=>{
  const source=fixture(512,60,x=>x<60?[42,30,96,255]:[0,0,0,0]);
  const points=[{x:20,y:30,t:0},{x:500,y:30,t:320}];
  const oil=draw(source,14,points,{size:28,pickup:0,pigment:0,pigmentInput:0});
  expect(oil.every((v,i)=>v===source.pixels[i])).toBe(true);
  const water=draw(fixture(512,60,()=>[0,0,0,0]),5,points,{size:28,load:0});
  const strongest=(x:number)=>Math.max(...Array.from({length:60},(_,y)=>water[(512*y+x)*4+3]!));
  expect(strongest(42)).toBeGreaterThan(40);
  expect(strongest(478)).toBeLessThan(4);
});

it('reuses only fully uniform surrounds, including alpha, with the exact same rounding',()=>{
  const src=fixture(136,96,(x,y)=>[41,83,195,x===64&&y===44?113:201]);
  const fast=new WetDiffusion(()=>src),scan=new WetDiffusion(()=>src);
  // Traverse the uniform area, enter the halo of one different pixel, then
  // cross it and reverse. Include different cache offsets and changed radii.
  for(const [x,r] of [[6,4],[9,4],[12,4],[35,4],[58,4],[80,4],[85,4],[90,5],[75,5],[51,5]] as const){
    fast.begin(x,x+20,40,59,r,x>=85?-2:2,0,src.area,src.area);
    scan.begin(x,x+20,40,59,r,2,0,undefined,src.area);
    for(let y=40;y<59;y++){
      const cached=fast.line(y),row=scan.line(y);
      expect(cached.subarray(fast.offset,fast.offset+80).every((v,i)=>v===row[i])).toBe(true);
    }
  }
});

it('slides cached pigment in both directions as a clipped window changes its stride',()=>{
  const src=fixture(390,276,(x,y)=>[x%256,y%256,(x*3+y)%256,(x+7*y)%256]);
  const fast=new WetDiffusion(()=>src),scan=new WetDiffusion(()=>src);
  for(const [x,y,dx,dy,r] of [[0,0,1,1,9],[7,6,1,1,9],[83,49,1,1,9],[155,96,1,1,9],
    [220,130,1,1,9],[198,111,-1,-1,9],[141,71,-1,-1,9],[61,21,-1,-1,9],[4,4,-1,-1,13]] as const){
    fast.begin(x,x+170,y,y+146,r,dx,dy,src.area,src.area);
    scan.begin(x,x+170,y,y+146,r,dx,dy,undefined,src.area);
    for(let j=y;j<y+146;j++){
      const cached=fast.line(j),row=scan.line(j);
      expect(cached.subarray(fast.offset,fast.offset+680).every((v,i)=>v===row[i])).toBe(true);
    }
  }
});

it('matches every wide filter sample as the source ring wraps and the pressure changes',async()=>{
  await prepareBroad();
  expect(broad).toBeDefined();
  const src=fixture(376,341,(x,y)=>[x%256,(x*5+y)%256,y%256,x%3?(y*7)%256:0]);
  const wide=new WetDiffusion(()=>src,src.area),plain=new WetDiffusion(()=>src);
  for(const [x,y,w,h,r] of [[2,3,254,320,120],[48,50,261,220,34],[120,5,256,336,1]] as const){
    for(const filter of [wide,plain])filter.begin(x,x+w,y,y+h,r,0,0,src.area,src.area);
    for(let j=y;j<y+h;j++){
      const fast=wide.line(j),expected=plain.line(j);
      expect(fast.subarray(0,w*4).every((value,i)=>value===expected[i])).toBe(true);
    }
  }
});
