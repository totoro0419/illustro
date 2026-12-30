import {removeAfterExit} from './surfaceMotion';
import type {WorkEntry} from '../persistence/workLibrary';
import {icon,type IconName} from './icons';
import {moveUnderline} from './homeMotion';
import './homeChoices.css';

function choice(label:string,glyph?:IconName){
  const button=document.createElement('button');
  button.type='button';
  if(glyph)button.innerHTML=icon(glyph);
  button.append(label);
  return button;
}

// The same catalogue is used for moving one work and a selection. Batch moves
// deliberately omit tags, so each work keeps its original tags.
export function organizeWorks(works:readonly WorkEntry[],folders:string[],target:WorkEntry|number){
  return new Promise<{folder:string;tags?:readonly string[]}|null>(resolve=>{
    const single=typeof target==='number'?null:target;
    const dialog=document.createElement('dialog'),form=document.createElement('form');
    dialog.className='illustro-app-dialog ih-organize';
    dialog.addEventListener('keydown',e=>e.stopPropagation());
    form.className='illustro-app-dialog-content';
    const title=document.createElement('h2');
    title.textContent=single?'作品を整理':target+'件の作品を移動';
    dialog.ariaLabel=title.textContent;
    form.append(title);
    function field(name:string,value:string,placeholder:string){
      const label=document.createElement('label'),input=document.createElement('input');
      label.textContent=name;input.type='text';input.value=value;input.placeholder=placeholder;
      input.autocomplete='off';input.dataset.userContent='';
      const list=document.createElement('div');list.className='ih-catalog-options';list.dataset.userContent='';
      label.append(input);form.append(label,list);
      return {input,list};
    }
    const {input:folder,list}=field('フォルダー',single?.catalogFolder??'','新しいフォルダー名');
    folder.maxLength=80;
    for(const value of ['',...folders]){
      const b=choice(value||'未分類',value?'open':undefined);
      b.value=value;b.onclick=()=>{folder.value=value;syncFolder();};list.append(b);
    }
    function syncFolder(){
      for(const b of list.querySelectorAll('button'))b.ariaPressed=String(b.value===folder.value.trim());
    }
    folder.oninput=syncFolder;syncFolder();
    let getTags:(()=>string[])|undefined;
    if(single){
      const tags=field('タグ',(single.catalogTags??[]).join(', '),'カンマで区切って追加');
      const names=[...new Set(works.flatMap(work=>work.catalogTags??[]))].sort((a,b)=>a.localeCompare(b,'ja-JP'));
      const read=()=>[...new Set(tags.input.value.split(/[,、，]/).map(v=>v.trim()).filter(Boolean))];
      getTags=read;
      function syncTags(){
        const current=read();
        tags.input.setCustomValidity(current.length>16?'タグは16個までです。':current.some(s=>s.length>32)?'各タグは32文字までです。':'');
        for(const b of tags.list.querySelectorAll('button')){
          b.ariaPressed=String(current.includes(b.value));b.disabled=current.length>=16&&b.ariaPressed==='false';
        }
      }
      for(const name of names){
        const b=choice(name);b.value=name;
        b.onclick=()=>{
          const values=read();
          tags.input.value=(values.includes(name)?values.filter(s=>s!==name):[...values,name]).join(', ');syncTags();
        };
        tags.list.append(b);
      }
      tags.input.oninput=syncTags;syncTags();
    }
    const actions=document.createElement('div'),cancel=choice('キャンセル'),save=choice(single?'保存':'移動');
    actions.className='illustro-app-dialog-actions';save.className='illustro-app-dialog-primary';save.type='submit';
    cancel.onclick=()=>dialog.close();actions.append(cancel,save);form.append(actions);
    form.onsubmit=e=>{e.preventDefault();dialog.close('save');};
    dialog.onclose=()=>{
      removeAfterExit(dialog);
      resolve(dialog.returnValue==='save'?{folder:folder.value.trim(),...(getTags?{tags:getTags()}:{})}:null);
    };
    dialog.append(form);document.body.append(dialog);
    const initial=list.querySelector<HTMLButtonElement>('[aria-pressed=true]')??cancel;
    initial.autofocus=true;dialog.showModal();
  });
}

export function installWorkFilters(root:HTMLElement){
  const star=choice('','star'),folders=document.createElement('nav');
  const favorites=root.querySelector<HTMLSelectElement>('#ihWorkFavorites')!;
  const selector=root.querySelector<HTMLSelectElement>('#ihWorkFolder')!;
  star.id='ihOnlyFavorites';star.ariaLabel=star.title='お気に入りだけ';
  star.onclick=()=>{
    favorites.value=favorites.value==='only'?'all':'only';
    favorites.dispatchEvent(new Event('change',{bubbles:true}));
  };
  root.querySelector('#ihScale')!.before(star);
  folders.id='ihFolderChoices';folders.ariaLabel='フォルダー';folders.hidden=true;
  root.querySelector('#ihSearchTools')!.after(folders);
  favorites.closest('label')!.hidden=true;
  selector.closest('label')!.hidden=true;
  let previous:readonly string[]|null=null;
  return (values:readonly string[])=>{
    const move=previous===values&&folders.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.value!==selector.value
      ?moveUnderline(folders):undefined;
    star.ariaPressed=String(favorites.value==='only');
    if(previous!==values){
      folders.replaceChildren();folders.hidden=!values.length;previous=values;
      for(const value of ['',...values]){
        const b=choice(value||'すべて',value?'open':undefined);
        b.value=value;if(value)b.dataset.userContent='';
        b.onclick=()=>{
          selector.value=value;selector.dispatchEvent(new Event('change',{bubbles:true}));
          b.scrollIntoView({block:'nearest',inline:'nearest'});
        };
        folders.append(b);
      }
    }
    for(const b of folders.querySelectorAll('button'))b.ariaPressed=String(b.value===selector.value);
    move?.();
  };
}

const tipGroups=[
  ['all','すべて',[]],['brush','ブラシ',['ブラシ・描画','ブラシ']],['smartFill','塗り',['塗り・線画','塗り']],
  ['color','色',['色・配色']],['layers','レイヤー',['レイヤー・合成','レイヤー']],
  ['selection','選択・変形',['選択・変形']],['effects','効果',['画像効果・仕上げ']],
  ['ruler','定規・図形・文字',['定規・図形・文字']],['gradient','グラデーション・画材',['グラデーション・画材']],
  ['reference','資料・素材',['資料・素材・再利用']],['settings','画面・入力',['画面・端末・入力']],
  ['save','履歴・保存',['履歴・保存・出力']],['automation','自動化',['自動化・記録・補助']],
  ['editStroke','制作の流れ',['Illustro独自・制作の流れ']],
] as const satisfies readonly (readonly [IconName,string,readonly string[]])[];

export function installTipFilters(search:HTMLInputElement,refresh:()=>void){
  const nav=document.createElement('nav');nav.id='ihTipChoices';nav.ariaLabel='使い方を道具で絞り込む';
  let current:readonly string[]=[];
  function select(index:number){
    current=tipGroups[index]![2];
    nav.querySelectorAll('button').forEach((node,i)=>{node.ariaPressed=String(i===index);});
  }
  tipGroups.forEach(([glyph,label],index)=>{
    const b=choice(label,glyph);b.title=label;
    b.onclick=()=>{
      const move=moveUnderline(nav);
      select(index&&b.ariaPressed==='true'?0:index);refresh();move();
      nav.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
    };
    nav.append(b);
  });
  search.after(nav);select(0);
  return {matches:(category:string)=>!current.length||current.includes(category),reset:()=>{select(0);nav.scrollLeft=0;}};
}
