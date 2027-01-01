import {bindChoices,quickButton,quickPicker} from '../ui/quickPicker';
import {icon} from '../ui/icons';
import type {MaskData} from './mask';

type Kind='grow'|'shrink'|'border';
type AdjustmentHost={
  active:()=>MaskData|null;
  ready:()=>boolean;
  compute:(initial:MaskData,radius:number,kind:Kind)=>Promise<MaskData|null>;
  preview:(result:MaskData)=>void;
  restore:()=>void;
  apply:(result:MaskData)=>void;
};

// Only the outline changes during a preview. Always filter the original mask,
// coalescing slider events into one pending request behind the running one.
export function installRangeAdjustment(host:AdjustmentHost){
  const button=quickButton('範囲調整',undefined,false);
  button.id='selectionAdjust';button.hidden=true;
  button.innerHTML=icon('tune')+'<span>範囲調整</span>';
  const panel=quickPicker('rangeAdjustment','範囲調整');
  const options=document.createElement('div');options.className='adjustKinds';
  const slider=document.createElement('input'),number=document.createElement('input');
  slider.type='range';number.type='number';
  for(const field of [slider,number]){
    field.min='1';field.max='128';field.step='1';field.value='5';field.ariaLabel='調整幅（px）';
  }
  const inputs=document.createElement('div');inputs.className='adjustWidth';inputs.append(slider,number);
  const status=document.createElement('output');status.role='status';
  const cancel=quickButton('キャンセル'),apply=quickButton('適用','check');
  const actions=document.createElement('div');actions.append(cancel,apply);
  panel.append(options,inputs,status,actions);
  let original:MaskData|null=null,result:MaskData|null=null,kind:Kind='grow';
  let generation=0,working=false,queued=false;
  const dismiss=()=>{if(panel.matches(':popover-open'))panel.hidePopover();};
  async function compute(){
    if(working||!queued||!original)return;
    const initial=original,revision=generation;
    working=true;queued=false;
    try{
      const mask=await host.compute(initial,number.valueAsNumber,kind);
      if(revision!==generation||original!==host.active())return;
      if(!mask){host.restore();status.textContent='範囲が残りません。幅を小さくしてください。';return;}
      result=mask;host.preview(mask);
      status.textContent='';apply.disabled=false;
    }catch(error){
      if(revision===generation){host.restore();status.textContent=error instanceof Error?error.message:String(error);}
    }finally{
      working=false;
      if(queued)void compute();
    }
  }
  function request(){
    generation++;result=null;apply.disabled=true;queued=false;
    if(!original||!host.ready()){status.textContent='範囲を選び直してください。';return;}
    if(!number.value||!number.validity.valid){host.restore();status.textContent='1〜128 の整数を指定してください。';return;}
    slider.value=number.value;status.textContent='輪郭を更新中…';queued=true;void compute();
  }
  for(const [value,name] of [['grow','拡大'],['shrink','縮小'],['border','境界だけ']] as const){
    const item=quickButton(name);item.ariaPressed=String(kind===value);
    item.onclick=()=>{
      kind=value;
      for(const b of options.querySelectorAll('button'))b.ariaPressed=String(b===item);
      request();
    };
    options.append(item);
  }
  slider.oninput=()=>{number.value=slider.value;request();};
  number.oninput=request;
  cancel.onclick=dismiss;
  apply.onclick=()=>{
    if(!result||!host.ready()||host.active()!==original)return;
    const mask=result;dismiss();host.apply(mask);
  };
  bindChoices(button,panel,304,()=>{original=host.active();request();},()=>{
    generation++;queued=false;original=result=null;host.restore();
  });
  return {button,dismiss};
}
