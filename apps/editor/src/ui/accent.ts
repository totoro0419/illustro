import {fromHex,hex,hsvToRgb,rgbToHsv} from '../color/model';
import {accentMark} from './accentContrast';
import {icon} from './icons';
import {motionAllowed} from './motion';
import './accent.css';

const key='illustro.ui-accent.v1';
const choices=[
  ['rose','ローズ','#E05275'],['amber','アンバー','#F5A000'],
  ['blue','ブルー','#3478F6'],['green','グリーン','#16A376'],
  ['violet','バイオレット','#8758E8'],['mono','モノクロ','#363636'],
  ['aurora','オーロラ','var(--aurora-sample)'],['custom','カスタム','']
] as const;
type Choice=typeof choices[number];
const standard=choices.find(([id])=>id==='rose')!;

function readAccent(){
  try{
    const saved=JSON.parse(localStorage.getItem(key)??'null');
    const selected=choices.find(([id])=>id===saved?.id)??standard;
    const custom=typeof saved?.custom==='string'?fromHex(saved.custom):null;
    if(custom||selected[0]!=='custom')return {selected,custom:custom?hex(custom):standard[2]};
  }catch{/* Invalid preferences must not prevent startup. */}
  return {selected:standard,custom:standard[2]};
}

// One device preference, shared by Home and the studio. Never change the
// painting foreground, palette, vision filters or any document property.
export function accentSettings(){
  const root=document.documentElement;
  let {selected,custom}=readAccent();
  const box=document.createElement('section');box.id='uiAccent';
  box.innerHTML='<header><h3 id="uiAccentTitle">アクセントカラー</h3><button type="button">標準に戻す</button></header>'+
    '<div class="accent-options" role="radiogroup" aria-labelledby="uiAccentTitle"></div>'+
    '<div class="accent-editor" hidden><label>HEX<input type="text" aria-label="アクセントの色コード" aria-describedby="accentError" maxlength="7" spellcheck="false" autocomplete="off"></label></div>'+
    '<output role="status"></output>';
  const reset=box.querySelector('button')!,group=box.querySelector<HTMLElement>('.accent-options')!;
  const editor=box.querySelector<HTMLElement>('.accent-editor')!,code=editor.querySelector('input')!;
  const status=box.querySelector('output')!;
  const radios=choices.map(choice=>{
    const [id,title,paint]=choice;
    const label=document.createElement('label'),radio=document.createElement('input'),sample=document.createElement('i');
    radio.type='radio';radio.name='uiAccent';radio.value=id;
    sample.ariaHidden='true';
    if(id==='custom')sample.innerHTML=icon('tune');
    else sample.style.background=paint;
    label.append(radio,sample,title);group.append(label);
    radio.onchange=()=>{if(radio.checked)choose(choice);};
    return radio;
  });
  const ranges=['色相','彩度','明るさ'].map((name,i)=>{
    const label=document.createElement('label'),field=document.createElement('input');
    field.type='range';field.min='0';field.max=i?'100':'359';field.dataset.workspaceNative='';
    field.oninput=()=>{
      const [h,s,v]=values();
      custom=hex(hsvToRgb(h,s,v));code.value=custom;
      refreshRamps();apply();
    };
    field.onchange=save;
    label.append(name,field);editor.append(label);return field;
  });
  const error=document.createElement('p');error.id='accentError';error.className='accent-error';
  error.textContent='色コードは0〜9とA〜Fの6桁で入力してください。';error.hidden=true;
  editor.append(error);
  const values=()=>[+ranges[0]!.value,+ranges[1]!.value/100,+ranges[2]!.value/100] as const;
  function refreshRamps(){
    code.removeAttribute('aria-invalid');error.hidden=true;
    editor.style.setProperty('--sample',custom);
    const [h,s,v]=values();
    editor.style.setProperty('--bright',hex(hsvToRgb(h,s,1)));
    ranges.forEach((range,i)=>range.ariaValueText=range.value+(i?'%':'°'));
    editor.style.setProperty('--gray',hex(hsvToRgb(h,0,v)));
    editor.style.setProperty('--saturated',hex(hsvToRgb(h,1,v)));
  }
  function syncRanges(){
    const {h,s,v}=rgbToHsv(fromHex(custom)!);
    [Math.min(359,Math.round(h)),Math.round(s*100),Math.round(v*100)].forEach((n,i)=>ranges[i]!.value=String(n));
    refreshRamps();
  }
  function apply(){
    const [id,,paint]=selected;
    if(root.dataset.uiAccent!==id)root.dataset.uiAccent=id;
    if(id==='aurora'){
      root.style.removeProperty('--mark-light');
      root.style.removeProperty('--mark-dark');
      return;
    }
    const color=id==='custom'?custom:paint;
    root.style.setProperty('--mark-light',accentMark(color,false));
    root.style.setProperty('--mark-dark',accentMark(color,true));
  }
  function save(){
    try{localStorage.setItem(key,JSON.stringify({id:selected[0],custom}));status.textContent='';}
    catch{status.textContent='この端末にアクセントカラーを保存できませんでした。';}
  }
  function choose(choice:Choice,persist=true){
    selected=choice;
    const radio=radios[choices.indexOf(choice)]!;
    radio.checked=true;
    reset.hidden=choice===standard;
    editor.hidden=choice[0]!=='custom';
    editor.inert=editor.hidden;
    if(!editor.hidden){
      code.value=custom;syncRanges();
      if(persist){
        // Measure the final height. A reversal cancels the pending scroll.
        const reveal=()=>{
          if(!editor.hidden&&editor.isConnected)editor.scrollIntoView({block:'nearest',behavior:motionAllowed()?'smooth':'instant'});
        };
        const opening=editor.getAnimations().find(a=>'transitionProperty' in a&&a.transitionProperty==='height');
        if(opening)opening.finished.then(reveal,()=>{});
        else reveal();
      }
    }
    apply();
    if(persist){save();window.dispatchEvent(new Event('illustro:settings-changed'));}
  }
  reset.onclick=()=>{choose(standard);radios[choices.indexOf(standard)]!.focus({preventScroll:true});};
  code.onfocus=()=>code.select();
  code.oninput=()=>{
    const color=fromHex(code.value);
    if(!color){code.ariaInvalid='true';error.hidden=false;return;}
    custom=hex(color);syncRanges();apply();save();
  };
  code.onblur=()=>{code.value=custom;code.removeAttribute('aria-invalid');error.hidden=true;};
  code.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){e.stopPropagation();code.blur();}
    if(e.key==='Enter'){e.preventDefault();if(code.ariaInvalid!=='true')code.blur();}
  };
  choose(selected,false);
  return box;
}
