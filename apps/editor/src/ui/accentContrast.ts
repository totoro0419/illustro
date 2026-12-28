import {relativeLuminance} from '../color/harmony';
import {fromHex,hex,hslToRgb,rgbToHsl} from '../color/model';

/** Adjust only the rendered mark, never the chosen swatch. The tool face
 * in aurora.css is the least contrasting of the neutral selection surfaces. */
export function accentMark(color:string,dark:boolean):string{
  const face=fromHex(dark?'#515256':'#dedfe1')!;
  const background=relativeLuminance(face)+.05;
  const visible=(value:string)=>{
    const ink=relativeLuminance(fromHex(value)!)+.05;
    return dark?ink>=3*background:background>=3*ink;
  };
  if(visible(color))return color;

  // Search lightness at fixed hue and saturation. Check the actual rounded
  // bytes so that a near-threshold result cannot round below 3:1 in CSS.
  const {h,s,l}=rgbToHsl(fromHex(color)!);
  let failing=l,passing=dark?1:0;
  const at=(lightness:number)=>hex(hslToRgb(h,s,lightness));
  for(let i=0;i<12;i++){
    const mid=(failing+passing)/2;
    if(visible(at(mid)))passing=mid;
    else failing=mid;
  }
  return at(passing);
}
