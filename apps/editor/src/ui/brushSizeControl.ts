import type {FoundationPreset} from '@illustro/brush-rt';

export function sizeRange(preset:FoundationPreset){
 const [minimum,maximum]=preset.limits.size;
 const [preferredMin,preferredMax]=preset.uiSizeRange??[.1,1024];
 const min=Math.min(maximum,Math.max(minimum,preferredMin));
 return {min,max:Math.max(min,Math.min(maximum,preferredMax)),minimum,maximum};
}

export function sliderSize(preset:FoundationPreset,position:number){
 const {min,max}=sizeRange(preset);
 if(min<=0)return position;
 if(position<=0)return min;
 if(position>=1000)return max;
 const value=min*(max/min)**(position/1000);
 return Math.min(max,Math.max(min,Math.round(value*(value<10?100:10))/(value<10?100:10)));
}

export function syncBrushSize(slider:HTMLInputElement,number:HTMLInputElement,preset:FoundationPreset){
 const {min,max,minimum,maximum}=sizeRange(preset),logScale=min>0;
 const source=preset.id;
 if(slider.dataset.sizeSource!==source)slider.dataset.sizeSource=source;
 if(slider.dataset.sizeLow!==String(min))slider.dataset.sizeLow=String(min);
 if(slider.dataset.sizeHigh!==String(max))slider.dataset.sizeHigh=String(max);
 const lo=String(logScale?0:min),hi=String(logScale?1000:max),step=logScale?'1':'0.01';
 if(slider.min!==lo)slider.min=lo;
 if(slider.max!==hi)slider.max=hi;
 if(slider.step!==step)slider.step=step;
 const position=String(logScale?(max===min?0:Math.round(1000*Math.log(preset.size/min)/Math.log(max/min))):preset.size);
 if(slider.value!==position)slider.value=position;
 const label=preset.size+' ピクセル';
 if(slider.getAttribute('aria-valuetext')!==label)slider.setAttribute('aria-valuetext',label);
 if(number.min!==String(minimum))number.min=String(minimum);
 if(number.max!==String(maximum))number.max=String(maximum);
 if(document.activeElement!==number&&number.value!==String(preset.size))number.value=String(preset.size);
}
