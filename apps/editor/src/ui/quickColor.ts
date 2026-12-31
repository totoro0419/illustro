import {currentSwatch} from '../color/palettePreview';
import {uiLocale} from './language';
import {clamp,hex,hsvToRgb,type ForegroundColor,type RGB,type Triple} from '../color/model';
import type {installColorPanel} from '../color/panel';
import {bindChoices,quickButton,quickPicker} from './quickPicker';

export type Picker=ReturnType<typeof installColorPanel>['hsvPicker'];

// One visit is one foreground change. The hue and SV gestures share the
// full panel's hue memory (including grayscale), as well as its undo point.
export function installQuickColor(button:HTMLButtonElement,state:ForegroundColor,hsv:Picker,showPanel:()=>void,onPick:()=>void,layerInks:()=>readonly RGB[]){
  const panel=quickPicker('quickColor','描画色');
  const bar=document.createElement('div');bar.className='quick-bar';
  const compare=document.createElement('i');compare.ariaHidden='true';
  const code=document.createElement('output');
  const details=quickButton('色の詳細','tune');details.id='quickColorPanel';
  details.onclick=()=>{panel.hidePopover();showPanel();};
  const feedback=document.createElement('output');feedback.className='quick-save-message';
  const saved=currentSwatch(state,feedback);
  bar.append(compare,code,saved.button,details);
  saved.button.addEventListener('click',saved.sync);
  const hue=document.createElement('input');hue.type='range';hue.min='0';hue.max='360';hue.ariaLabel='色相';hue.dataset.workspaceNative='';
  const plane=document.createElement('div');plane.className='quick-sv';plane.tabIndex=0;
  plane.role='group';plane.ariaLabel='彩度と明度';plane.ariaKeyShortcuts='ArrowLeft ArrowRight ArrowUp ArrowDown';
  const marker=document.createElement('i');plane.append(marker);
  const colors=document.createElement('div');colors.className='quick-swatches';
  panel.append(bar,feedback,hue,plane,colors);
  let editing=false;
  let drag:{id:number;before:Triple|null}|null=null;
  let frame=0,pending:PointerEvent|undefined;
  const discard=()=>{
    if(frame)cancelAnimationFrame(frame);
    frame=0;pending=undefined;
  };
  const reflect=()=>{
    const {s,v}=hsv.getSv(),h=hsv.getHue();
    const color=hex(state.current);
    saved.button.style.visibility=editing?'hidden':'';if(!editing)saved.sync();
    code.value=color;compare.style.backgroundColor=color;
    hue.value=String(Math.round(h));hue.ariaValueText=hue.value+'°';
    plane.style.setProperty('--pure',hex(hsvToRgb(h,1,1)));
    marker.style.left=s*100+'%';marker.style.top=(1-v)*100+'%';
    plane.ariaDescription='彩度 '+Math.round(s*100)+'%　明度 '+Math.round(v*100)+'%';
  };
  const preview=(h:number,s:number,v:number)=>{
    if(!editing){hsv.begin();editing=true;}
    hsv.onPreview(h,s,v);reflect();
  };
  // Cancel only the interrupted adjustment. An earlier hue choice in this
  // visit is still a preview; Escape can still revert the whole visit.
  function begin(e:PointerEvent){
    if(e.button!==0||!e.isPrimary||drag){e.preventDefault();return false;}
    drag={id:e.pointerId,before:editing?{h:hsv.getHue(),...hsv.getSv()}:null};
    return true;
  }
  function cancel(e:PointerEvent){
    if(drag?.id!==e.pointerId)return;
    const {before}=drag;drag=null;discard();
    if(before)hsv.onPreview(before.h,before.s,before.v);
    else if(editing){hsv.cancel();editing=false;}
    reflect();
  }
  hue.onpointerdown=e=>{if(begin(e))hue.setPointerCapture(e.pointerId);};
  hue.onpointerup=e=>{if(drag?.id===e.pointerId)drag=null;};
  hue.onlostpointercapture=hue.onpointercancel=cancel;
  hue.oninput=()=>{
    if(!panel.matches(':popover-open'))return;
    const {s,v}=hsv.getSv();preview(+hue.value,s,v);
  };
  function sample(e:PointerEvent){
    const r=plane.getBoundingClientRect();
    preview(hsv.getHue(),clamp((e.clientX-r.left)/r.width),clamp((r.bottom-e.clientY)/r.height));
  }
  plane.onpointerdown=e=>{
    if(!begin(e))return;
    e.preventDefault();plane.setPointerCapture(e.pointerId);sample(e);
  };
  plane.onpointermove=e=>{
    if(e.pointerId!==drag?.id)return;
    pending=e;
    if(!frame)frame=requestAnimationFrame(()=>{
      frame=0;
      if(pending)sample(pending);
      pending=undefined;
    });
  };
  plane.onpointerup=e=>{
    if(e.pointerId!==drag?.id)return;
    discard();drag=null;sample(e);panel.hidePopover();
  };
  plane.onlostpointercapture=plane.onpointercancel=cancel;
  panel.onkeydown=e=>{
    if(e.target!==plane&&e.target!==hue)return;
    if(e.key==='Enter'){e.preventDefault();panel.hidePopover();return;}
    if(e.target!==plane||!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    const {s,v}=hsv.getSv(),step=e.shiftKey?.1:.01;
    preview(hsv.getHue(),clamp(s+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0)),
      clamp(v+(e.key==='ArrowUp'?step:e.key==='ArrowDown'?-step:0)));
  };
  bindChoices(button,panel,280,()=>{
    feedback.textContent='';
    const distinct=new Set([hex(state.current)]);
    colors.replaceChildren();
    // Keep the swap slot first. When returning to a layer, expose its
    // pigments within the same row even after global history has moved on.
    const local=layerInks(),localCodes=new Set(local.map(hex));
    for(const c of [state.previous,...local,...state.history,...state.palette.swatches.map(item=>item.color)]){
      const value=hex(c);if(distinct.has(value))continue;
      distinct.add(value);
      const b=quickButton(value,undefined,false);
      if(localCodes.has(value)){
        b.dataset.layerInk=value;
        b.title=b.ariaLabel=(uiLocale()==='en-US'?'Used on this layer ':'このレイヤーで使った色 ')+value;
      }
      b.style.setProperty('--swatch',value);
      b.onclick=()=>{
        if(editing){hsv.cancel();editing=false;}
        state.choose(c,state.sourceFor(c));panel.hidePopover();onPick();
      };
      colors.append(b);
      if(colors.childElementCount===6)break;
    }
    reflect();
  },cancel=>{
    discard();
    if(editing){
      if(cancel||drag)hsv.cancel();
      else{hsv.commit();onPick();}
    }
    editing=false;drag=null;
  });
}
