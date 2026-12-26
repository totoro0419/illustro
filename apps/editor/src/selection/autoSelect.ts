/** C06 pixel-derived selection. Transparent pixels are never treated as white. */
import type {MaskData} from './mask';
import {fillBoundaries} from '../fill/pixels';
import {spans} from '../fill/spans';
export type AnalyzeOptions=Readonly<{
  action:'color'|'brightness'|'alpha'|'lineRegion';
  width:number;height:number;seedX:number;seedY:number;
  tolerance:number;connected:boolean;brightnessMin:number;brightnessMax:number;
}>;
export function selectFromPixels(pixels:Uint8ClampedArray|Uint8Array,options:AnalyzeOptions):MaskData{
  const {width,height,action,tolerance,connected}=options;
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||
    width*height>64_000_000||pixels.length!==width*height*4)throw Error('選択対象の画像データが正しくありません。');
  const n=width*height,alpha=new Uint8Array(n);
  const x=Math.max(0,Math.min(width-1,Math.floor(options.seedX))),
    y=Math.max(0,Math.min(height-1,Math.floor(options.seedY))),seed=y*width+x;
  if(action==='lineRegion'){
    // Same boundaries and four-neighbour rule as fill. Only the island
    // under the seed matters, so no labels or topology for other islands.
    const {walls}=fillBoundaries(new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength),width,height,tolerance,0,[]);
    if(walls[seed]||spans(width,height,seed,i=>!walls[i]&&!alpha[i],i=>{alpha[i]=255;}))
      throw Error('閉じた領域がありません。線の上や隙間のある領域を避けてください。');
    return {width,height,alpha};
  }
  const s=seed*4,target=[pixels[s]!,pixels[s+1]!,pixels[s+2]!,pixels[s+3]!];
  const toleranceValue=Math.max(0,Math.min(100,tolerance))*2.55;
  // Scale the exact four-decimal weights to integers. Floating-point sums
  // can put neutral white below 255 and exclude it from a 255–255 band.
  const brightnessMin=Math.max(0,Math.min(255,options.brightnessMin))*10000;
  const brightnessMax=Math.max(brightnessMin,Math.min(255,options.brightnessMax)*10000);
  function match(i:number){
    const offset=i*4,r=pixels[offset]!,g=pixels[offset+1]!,b=pixels[offset+2]!,a=pixels[offset+3]!;
    if(action==='alpha')return a;
    if(action==='brightness'){
      if(a===0)return 0;
      const v=2126*r+7152*g+722*b;
      return v>=brightnessMin&&v<=brightnessMax?a:0;
    }
    // Alpha is an independent channel: a transparent background is not white.
    // Fully transparent pixels can retain unrelated RGB after an import.
    if(!a&&!target[3])return 255;
    const colorDistance=Math.sqrt(((r-target[0]!)**2+(g-target[1]!)**2+(b-target[2]!)**2)/3);
    const channelDistance=Math.max(colorDistance,Math.abs(a-target[3]!));
    if(channelDistance>toleranceValue)return 0;
    const edge=toleranceValue?Math.min(1,(toleranceValue-channelDistance)/Math.max(1,toleranceValue*.2)):1;
    return Math.round(255*edge);
  }
  if(!connected||action==='alpha'){
    for(let i=0;i<n;i++)alpha[i]=match(i);
    return {width,height,alpha};
  }
  // The resulting weights also mark visited pixels. Queue adjacent runs,
  // not one integer and one visited byte for every canvas pixel.
  let weight=0;
  spans(width,height,seed,i=>!alpha[i]&&(weight=match(i))>0,i=>{alpha[i]=weight;});
  return {width,height,alpha};
}
