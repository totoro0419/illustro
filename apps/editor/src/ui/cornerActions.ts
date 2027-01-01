import {reportSettings} from './settingsOverview';
import './cornerActions.css';
import {icon,type IconName} from './icons';

// Five independent, persistent assignments. Use the actual existing command
// buttons, not a second undo/redo or canvas implementation.
const options=[
 ['undo','元に戻す','undo'],['redo','やり直す','redo'],
 ['flipH','左右反転','flipH'],['flipV','上下反転','flipV'],
 ['switchDrawingTool','ペン・消しゴム切替','eraser'],
 ['paint','ブラシ','brush'],['erase','消しゴム','eraser'],
 ['eyedropper','スポイト','eyedropper'],['smartFill','塗りつぶし','smartFill'],
 ['selection','選択範囲','selection'],['transform','変形','transform'],
 ['move','移動','move'],['smudge','混色','smudge'],['shapes','図形','shape'],
 ['rulers','定規','guide'],['layer','レイヤー','layers'],
 ['colorPage','色','color'],['brushPage','ブラシ一覧','brush'],
 ['fitView','全体表示','zoom'],['resetRotation','回転を戻す','recover'],
 ['panView','キャンバス移動','move'],
] as const satisfies readonly (readonly [string,string,IconName])[];
type Action=typeof options[number][0];
const defaults:readonly Action[]=['undo','redo','flipH','flipV','switchDrawingTool'];
const key='illustro.studio.corner-actions.v1';
const isAction=(v:unknown):v is Action=>options.some(o=>o[0]===v);
function read():Action[]{
 try{
   const v:unknown=JSON.parse(localStorage.getItem(key)??'null');
   if(Array.isArray(v)&&v.length===5&&v.every(isAction)&&new Set(v).size===5)return v;
 }catch{/* storage unavailable or invalid */}
 return [...defaults];
}
export function installCornerActions(utility:HTMLElement){
 const source=(id:Action)=>document.getElementById(id) as HTMLButtonElement;
 let assignments=read();
 utility.setAttribute('aria-label','右下のクイック操作');
 const details=document.createElement('section');details.id='studioCornerSettings';details.className='ih-setting-section';
 const summary=document.createElement('h3');summary.textContent='広い画面用の5ボタン';
 const intro=document.createElement('p');intro.textContent='変更する位置を押してください。割当済みの機能を選ぶと、その位置と入れ替わります。';
 const preview=document.createElement('div');preview.className='studio-corner-preview';let selected=0;
 const history=document.createElement('div');history.className='historyFallback';
 document.getElementById('historyBoxBody')!.prepend(history);
 const parked=document.createElement('div');parked.hidden=true;utility.after(parked);
 const fields=document.createElement('div');fields.className='studio-corner-fields';fields.hidden=true;
 const selects=defaults.map((_,i)=>{
   const row=document.createElement('label');row.textContent=(i+1)+'番目';
   const select=document.createElement('select');select.id='studioCornerSlot'+(i+1);select.ariaLabel=(i+1)+'番目のボタン';
   for(const [id,label] of options)select.add(new Option(label,id));
   row.append(select);fields.append(row);return select;
 });
 const choices=document.createElement('div');choices.className='studio-corner-options';
 choices.setAttribute('role','group');choices.ariaLabel='割り当てる機能';
 const buttons=options.map(([id,label,glyph])=>{
   const b=document.createElement('button');b.type='button';b.value=id;
   b.innerHTML=icon(glyph);b.append(label);
   const position=document.createElement('small');position.ariaHidden='true';b.append(position);
   b.onclick=()=>{
     const selection=selects[selected]!;
     selection.value=id;selection.dispatchEvent(new Event('change',{bubbles:true}));
   };
   choices.append(b);return {b,position,id,label};
 });
 const reset=document.createElement('button');reset.type='button';reset.id='studioCornerReset';reset.textContent='初期配置に戻す';
 const status=document.createElement('output');status.role='status';
 details.append(summary,intro,preview,choices,fields,reset,status);
 (document.getElementById('ihCornerSettings')??document.getElementById('workspaceBoxBody')!).append(details);

 const proxy=(id:Action)=>{
   const [,label,glyph]=options.find(o=>o[0]===id)!;
   const original=source(id),b=document.createElement('button');
   b.type='button';b.ariaLabel=label;b.title=label;b.innerHTML=icon(glyph);
   const sync=()=>{
     b.disabled=original.disabled;
     for(const attr of ['aria-pressed','aria-expanded','aria-busy']){
       const value=original.getAttribute(attr);
       if(value===null)b.removeAttribute(attr);else b.setAttribute(attr,value);
     }
     if(id==='switchDrawingTool'){
       b.innerHTML=original.innerHTML;b.ariaLabel=original.ariaLabel;b.title=original.title;
     }
   };
   new MutationObserver(sync).observe(original,{attributes:true,attributeFilter:['disabled','aria-pressed','aria-expanded','aria-busy','aria-label','title'],childList:true});
   b.onclick=()=>original.click();sync();return b;
 };
 // Original primary buttons retain their IDs, state and direct handlers.
 // When reassigned, keep the original available in the display menu.
 const originalActions=new Set<Action>(defaults);
 const proxies=new Map(options.filter(o=>!originalActions.has(o[0])).map(o=>[o[0],proxy(o[0])]));
 const flips=['flipH','flipV'] as const;
 const viewCopies=new Map(flips.map(id=>[id,proxy(id)]));
 function render(){
   reportSettings(details,assignments.filter((id,i)=>id!==defaults[i]).length);
   for(const id of ['undo','redo'] as const)if(!assignments.includes(id))history.append(source(id));
   if(!assignments.includes('switchDrawingTool'))parked.append(source('switchDrawingTool'));
   for(const id of flips){
     const copy=viewCopies.get(id)!;
     copy.remove();
     source('panView').before(assignments.includes(id)?copy:source(id));
   }
   utility.replaceChildren(...assignments.map((id,i)=>{
     const b=originalActions.has(id)?source(id):proxies.get(id)!;
     b.dataset.cornerSlot=String(i+1);b.dataset.cornerAction=id;return b;
   }));
   for(const id of defaults)if(!assignments.includes(id)){
     delete source(id).dataset.cornerSlot;delete source(id).dataset.cornerAction;
   }
   selects.forEach((s,i)=>{s.value=assignments[i]!;s.parentElement!.hidden=i!==selected;});
   for(const {b,position,id,label} of buttons){
     const index=assignments.indexOf(id);
     position.textContent=index<0?'':String(index+1);
     b.ariaPressed=String(index===selected);
     b.ariaLabel=b.title=label+(index<0?'':'（'+(index+1)+'番目）');
   }
   preview.replaceChildren(...assignments.map((id,i)=>{
     const item=document.createElement('button');item.type='button';item.ariaPressed=String(i===selected);
     item.title=item.ariaLabel=(i+1)+'番目 '+options.find(o=>o[0]===id)![1];
     item.onclick=()=>{
       selected=i;render();(preview.children[i] as HTMLButtonElement).focus({preventScroll:true});
       choices.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
     };
     item.innerHTML=icon(options.find(o=>o[0]===id)![2]);return item;
   }));
 }
 function save(next:Action[]){
   assignments=next;render();
   try{localStorage.setItem(key,JSON.stringify(next));status.textContent='設定を保存しました。';}
   catch{status.textContent='この画面では変更されましたが、端末に保存できませんでした。';}
 }
 selects.forEach((s,i)=>s.onchange=()=>{
   if(!isAction(s.value))return;
   const next=[...assignments],j=next.indexOf(s.value);
   if(j>=0)next[j]=next[i]!;
   next[i]=s.value;save(next);
 });
 reset.onclick=()=>save([...defaults]);
 render();
}
