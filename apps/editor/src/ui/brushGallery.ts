import type {FoundationPreset} from '@illustro/brush-rt';
import {groups,studioCategory} from '../brushCatalog';
import {icon} from './icons';
import './brushGallery.css';

declare const __BRUSH_INDEX__:string[],__BRUSH_SHEET__:string;
const slots=new Map((typeof __BRUSH_INDEX__==='undefined'?[]:__BRUSH_INDEX__).map((id,i)=>[id,i]));
const atlas=new Image();
if(slots.size) atlas.src=new URL(__BRUSH_SHEET__,document.baseURI).href;
export function preloadSample(canvas:HTMLCanvasElement,id:string,ready:()=>void,fallback:()=>void){
 const n=slots.get(id);
 if(n===undefined)return fallback();
 const draw=()=>{
  const ctx=canvas.getContext('2d');
  if(!ctx||!atlas.naturalWidth)return fallback();
  ctx.drawImage(atlas,n%10*232,Math.floor(n/10)*72,232,72,0,0,canvas.width,canvas.height);
  ready();
 };
 if(atlas.complete)draw();else atlas.decode().then(draw,fallback);
}

export function gallery(choose:(id:string)=>void,favorite:(id:string)=>boolean,toggle:(id:string)=>void,
 sample:(c:HTMLCanvasElement,p:FoundationPreset)=>void){
 const root=document.createElement('dialog');root.id='brushGallery';root.ariaLabel='ブラシ一覧';root.tabIndex=-1;
 root.innerHTML='<header><strong>ブラシ一覧</strong><span></span><button type="button" aria-label="閉じる">×</button></header><input type="search" aria-label="ブラシを検索" placeholder="名前・用途で検索"><nav aria-label="ブラシの分類"></nav><main></main>';
 document.body.append(root);
 const grid=root.querySelector('main')!,nav=root.querySelector('nav')!,search=root.querySelector('input')!;
 const count=root.querySelector('header span')!;
 let list:readonly FoundationPreset[]=[],active='',section='すべて',scroll=0;
 const category=(p:FoundationPreset)=>p.id.startsWith('user-brush-')||!slots.has(p.id)&&slots.size?'自作':studioCategory(p);
 const tabs=['すべて','お気に入り','自作',...groups];
 function render(){
  const q=search.value.trim().normalize('NFKC').toLowerCase();
  const matches=list.filter(p=>(section==='すべて'||(section==='お気に入り'?favorite(p.id):category(p)===section))&&
   [p.name,p.purpose,category(p),p.id].join(' ').normalize('NFKC').toLowerCase().includes(q));
  count.textContent=matches.length+'本';grid.replaceChildren();
  for(const tab of nav.querySelectorAll('button'))tab.ariaPressed=String(tab.textContent===section);
  if(!matches.length){grid.textContent=section==='お気に入り'?'星を押すとここに追加できます。':'該当するブラシがありません。';return;}
  for(const name of [...groups,'自作']){
   const items=matches.filter(p=>category(p)===name);
   if(!items.length)continue;
   const h=document.createElement('h3');h.textContent=name;grid.append(h);
   const cards=document.createElement('section');grid.append(cards);
   for(const p of items){
    const card=document.createElement('div'),pick=document.createElement('button'),star=document.createElement('button');
    pick.type=star.type='button';pick.ariaPressed=String(active===p.id);pick.dataset.brushId=p.id;
    const title=document.createElement('span');title.textContent=p.name;
    const canvas=document.createElement('canvas');canvas.width=232;canvas.height=72;
    pick.append(title,canvas);pick.title=p.purpose;pick.onclick=()=>{root.close();choose(p.id);};
    star.innerHTML=icon('star');star.ariaLabel=p.name+'のお気に入り';star.ariaPressed=String(favorite(p.id));
    star.onclick=()=>{toggle(p.id);star.ariaPressed=String(favorite(p.id));if(section==='お気に入り')render();};
    card.append(pick,star);cards.append(card);sample(canvas,p);
   }
  }
 }
 for(const name of tabs){
   const tab=document.createElement('button');tab.type='button';tab.textContent=name;
   tab.onclick=()=>{section=name;render();grid.scrollTop=0;tab.scrollIntoView({inline:'nearest',block:'nearest'});};nav.append(tab);
 }
 search.oninput=()=>{render();grid.scrollTop=0;};
 root.querySelector('header button')!.addEventListener('click',()=>root.close());
 root.onclick=e=>{const r=root.getBoundingClientRect();if(e.target===root&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))root.close();};
 grid.onscroll=()=>{if(root.open)scroll=grid.scrollTop;};
 root.onclose=()=>grid.replaceChildren();
 root.onkeydown=e=>e.stopPropagation();
 return (brushes:readonly FoundationPreset[],id:string)=>{
   list=brushes;active=id;render();root.showModal();root.focus({preventScroll:true});grid.scrollTop=scroll;
 };
}
