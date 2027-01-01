import {enterGroup} from '../ui/motion';
import {editSession} from '../ui/editSession';

import {ADJUSTMENT_KINDS,type LayerAdjustment,type LayerBlend} from '@illustro/core';
import {button,labelledField,numberField,paintPreview,selectField} from '../artwork/tools';
import {observeSamples} from './effectLibrary';
import {comparisonHold} from './comparisonHold';
import {applyRasterEffects} from './rasterFilters';
import {newEffect,readEffectSteps,toneEffects,type EffectStep} from './rasterSettings';
import {installToneCurvePanel} from './toneCurvePanel';

type Session=Readonly<{
  display:(image:ImageData|null)=>void;
  initial:LayerAdjustment|null;strength:number;clipped:boolean;selected:boolean;
  preview:(blend:LayerBlend,strength:number,clipped:boolean,useSelection:boolean,signal:AbortSignal)=>Promise<readonly [ImageData,ImageData]>;
  apply:(blend:LayerBlend,strength:number,clipped:boolean,useSelection:boolean,label:string)=>Promise<void>;
}>;

let identity:Uint8Array|undefined;
export function buildAdjustment(step:EffectStep):LayerAdjustment{
  if(!ADJUSTMENT_KINDS.some(kind=>kind===step.kind))throw Error('調整の種類が対応していません。');
  if(!identity){
    identity=new Uint8Array(16**3*4);
    for(let i=0;i<16**3;i++){
      identity[i*4]=(i&15)*17;identity[i*4+1]=((i>>4)&15)*17;
      identity[i*4+2]=(i>>8)*17;identity[i*4+3]=255;
    }
  }
  const colors=applyRasterEffects(identity,256,16,[step],null),packed=new Uint8Array(16**3*3);
  for(let i=0,j=0;i<colors.length;i+=4){
    packed[j++]=colors[i]!;packed[j++]=colors[i+1]!;packed[j++]=colors[i+2]!;
  }
  return {kind:step.kind as LayerAdjustment['kind'],values:step.values,cube:btoa(String.fromCharCode(...packed)),
    ...(step.curve?{curve:step.curve}:{})};
}

export function installAdjustmentPanel(host:HTMLElement,open:(edit:boolean)=>Promise<Session>,canEdit:()=>boolean){
  const panel=document.createElement('details');panel.className='c06-clipboard-panel';
  const title=document.createElement('summary');title.textContent='色の調整レイヤー';
  const fields=document.createElement('div');fields.className='c06-clipboard-grid adjustment-controls';fields.hidden=true;
  const kind=selectField(fields,'調整の種類',ADJUSTMENT_KINDS.map(id=>[id,toneEffects[id].label] as const));
  kind.parentElement!.hidden=true;
  const choices=document.createElement('div');choices.className='effect-library adjustment-samples';
  const samples=observeSamples(choices);
  const target=selectField(fields,'作用先',[['below','この層より下の全体'],['clip','直下のクリッピング元の範囲']]);
  const mask=document.createElement('input');mask.type='checkbox';labelledField(fields,'現在の選択に範囲を限定する',mask);
  const strength=numberField(fields,'強さ（%）',100,0,100);
  const parameters=document.createElement('div');parameters.className='c06-clipboard-grid';fields.append(parameters);
  const before=document.createElement('canvas'),after=document.createElement('canvas'),comparison=document.createElement('div');
  comparison.className='assist-previews';comparison.hidden=true;fields.append(comparison);
  for(const [label,canvas] of [['変更前',before],['調整後',after]] as const){
    const figure=document.createElement('figure'),caption=document.createElement('figcaption');
    canvas.setAttribute('aria-label',label);caption.textContent=label;figure.append(canvas,caption);comparison.append(figure);
  }
  const status=document.createElement('output');status.setAttribute('role','status');
  const pickers=ADJUSTMENT_KINDS.map(id=>{
    const choice=button(toneEffects[id].label,async()=>{
      if(!session)await start(false,id);
      else if(step.kind!==id){kind.value=id;kind.dispatchEvent(new Event('change'));}
    },status);
    const tile=document.createElement('canvas');tile.ariaHidden='true';tile.width=64;tile.height=40;tile.dataset.kind=id;
    choice.prepend(tile);choices.append(choice);samples.observe(tile);
    return choice;
  });
  function markChoice(){
    pickers.forEach((choice,i)=>choice.ariaPressed=String(!!session&&ADJUSTMENT_KINDS[i]===step.kind));
    actions.hidden=!session;syncEdit();
  }
  let session:Session|null=null,step=newEffect('brightness'),version=0;
  // The adjustment preview is already bounded to 360px. Keep the latest
  // comparison pair until this session closes, including while tuning.
  let shown:readonly [ImageData,ImageData]|undefined;
  const hold=comparisonHold(()=>{
    if(!session||!shown)return false;
    session.display(shown[0]);return true;
  },()=>{if(shown)session?.display(shown[1]);});
  hold.button.disabled=true;fields.prepend(hold.button);
  let frame=0,opening=false,busy=false,queued=false;
  let preview:AbortController|undefined;
  let built:{step:EffectStep;blend:LayerBlend}|undefined;
  const draft=editSession(panel,async()=>{
    if(!session)return;
    const current=session;
    await current.apply(...options(),toneEffects[step.kind as LayerAdjustment['kind']].label);
    current.display(null);session=null;fields.hidden=true;invalidate();
    status.textContent='調整を作品に保存しました。';
  },status,()=>discard(),()=>kind.selectedOptions[0]!.text+'の調整',()=>{
    panel.open=true;fields.scrollIntoView({block:'nearest'});strength.focus({preventScroll:true});
  });
  function discard(){opening=false;status.textContent='';session?.display(null);draft.cancel();session=null;fields.hidden=true;invalidate();}
  function confirmPreview(){draft.mark();initial.hidden=true;}
  function invalidate(changed=true){
    version++;comparison.hidden=true;
    if(!session){
      hold.reset();hold.button.disabled=true;shown=undefined;
      preview?.abort();
      cancelAnimationFrame(frame);frame=0;queued=false;built=undefined;markChoice();
      return;
    }
    if(changed)confirmPreview();
    schedule();
  }
  function schedule(){
    if(busy){queued=true;return;}
    if(frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(session)void compare().catch(error=>{status.textContent=String(error);});
    });
  }
  function render(){
    markChoice();parameters.replaceChildren();
    if(step.kind==='curves'){
      installToneCurvePanel(parameters,step,(edited,preview)=>{step=edited;invalidate(!preview);},status,confirmPreview);
      return;
    }
    toneEffects[step.kind as LayerAdjustment['kind']].parameters.forEach((param,index)=>{
      function write(n:number){
        const values=[...step.values];values[index]=n;step={...step,values};invalidate();
      }
      if(param.min===0&&param.max===1&&param.step===1){
        const toggle=document.createElement('input');toggle.type='checkbox';toggle.checked=!!step.values[index];
        labelledField(parameters,param.label,toggle);toggle.onchange=()=>write(Number(toggle.checked));
      }else if((step.kind==='levels'&&index===5)||(step.kind==='balance'&&index===0)){
        const options=step.kind==='levels'?['RGB','赤','緑','青']:['暗部','中間','明部'];
        const menu=selectField(parameters,step.kind==='levels'?'成分':'調整する部分',options.map((name,i)=>[String(i+param.min),name]));
        menu.value=String(step.values[index]);menu.onchange=()=>write(Number(menu.value));
      }else{
        const field=numberField(parameters,param.label,step.values[index]!,param.min,param.max,param.step);
        field.oninput=()=>write(field.valueAsNumber);
      }
    });
  }
  async function start(edit:boolean,initialKind?:LayerAdjustment['kind']){
    if(draft.dirty()){status.textContent='現在の調整を適用または破棄してください。';return;}
    discard();
    opening=true;const ticket=++version;
    const opened=await open(edit).finally(()=>{if(ticket===version)opening=false;});
    if(ticket!==version)return;
    session=opened;
    const saved=opened.initial??null;
    step=saved?{...newEffect(saved.kind),values:saved.values,...(saved.curve?{curve:saved.curve}:{})}:newEffect(initialKind??'brightness');
    kind.value=step.kind;target.value=opened.clipped?'clip':'below';
    mask.checked=!edit&&opened.selected;mask.disabled=!opened.selected;strength.value=String(opened.strength);
    mask.parentElement!.hidden=!opened.selected;fields.hidden=false;render();initial.hidden=!!saved;if(!saved)invalidate(false);
    status.textContent=saved?'保存した調整を開きました。':'元の絵を保ったまま、現在のレイヤーの上に調整を追加します。';
  }
  kind.onchange=()=>{
    step=newEffect(kind.value as LayerAdjustment['kind']);invalidate();render();enterGroup(parameters);
  };
  for(const control of [target,mask,strength])control.onchange=()=>invalidate();
  function options(){
    if(!session||!readEffectSteps([step])||!strength.validity.valid||!strength.value)throw Error('調整の設定を確認してください。');
    // Strength and scope do not change the colour cube. Parameter
    // edits always replace the immutable step.
    if(built?.step!==step)built={step,blend:{mode:'normal',space:'encoded',seed:0,adjustment:buildAdjustment(step)}};
    return [built.blend,strength.valueAsNumber/100,target.value==='clip',mask.checked] as const;
  }
  const actions=document.createElement('div');actions.className='box-actions';
  async function compare(){
    if(!session||busy)return;
    cancelAnimationFrame(frame);frame=0;
    const ticket=version,values=options(),current=session,effect=step.kind;
    busy=true;queued=false;preview=new AbortController();
    status.textContent='比較画像を作っています。';
    try{
      const [a,b]=await current.preview(...values,preview.signal);
      if(session!==current||step.kind!==effect||values[2]!==(target.value==='clip')||values[3]!==mask.checked)return;
      shown=[a,b];hold.button.disabled=false;
      if(!hold.held())current.display(b);
      if(ticket!==version)return;
      paintPreview(before,a.data,a.width,a.height);paintPreview(after,b.data,b.width,b.height);comparison.hidden=false;
      status.textContent='選んだ範囲と強さを反映した比較です。';
    }catch(error){if(ticket===version)throw error;}
    finally{busy=false;preview=undefined;if(queued&&session)schedule();}
  }
  const initial=button('この設定で追加',()=>{draft.mark();return draft.finish();},status);
  actions.append(button('前後を比較',compare,status),initial);
  const editLayer=button('選んだ調整レイヤーを編集',()=>start(true),status);
  const syncEdit=()=>{editLayer.hidden=!canEdit()||!!session;};
  panel.addEventListener('toggle',()=>{if(!panel.open)hold.release();if(!panel.open&&!draft.dirty())discard();if(panel.open)syncEdit();});
  document.addEventListener('illustro:panel-jump',()=>{hold.release();if(panel.open)syncEdit();});
  document.addEventListener('click',event=>{
    if((session||opening)&&!draft.dirty()&&event.target instanceof Element&&!panel.contains(event.target)
       &&event.target.closest('#paint,#erase,#smartFill,#selection,#shapes,#rulers,#transform,#layerPageList button,#home,[data-command],[data-action-id],#handTools button,#sheetClose,#studioDismiss,#effectsBoxBody summary'))discard();
  },true);
  fields.append(actions);
  panel.append(title,choices,
    fields,editLayer,status);host.append(panel);
  strength.oninput=()=>invalidate();
  return {releaseDocument(){
    // The previous drawing is detached. Never clear the new overlay.
    session=null;discard();panel.open=false;
  },fromEffect:async(value:EffectStep)=>{
    panel.open=true;
    await start(false,value.kind as LayerAdjustment['kind']);
    if(!session)return;
    strength.value=String(value.strength);
    step={...value,strength:100};
    render();invalidate();panel.scrollIntoView({block:'nearest'});
    status.textContent='調整レイヤーとしてプレビュー中です。対象と強さを確認して適用してください。';
  },show:(edit:boolean,initialKind?:LayerAdjustment['kind'])=>{panel.open=true;return start(edit,initialKind);}};
}
