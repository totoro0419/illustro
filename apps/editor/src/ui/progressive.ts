import {icon} from './icons';

/** Retain controls and their event handlers, including file inputs and live regions. */
export function disclosure(title:string,items:(Element|null|undefined)[]){
 const nodes=items.filter((x):x is Element=>!!x);
 if(!nodes.length)return;
 const section=document.createElement('details'),summary=document.createElement('summary');
 section.className='fine-controls';summary.textContent=title;
 nodes[0]!.before(section);section.append(summary,...nodes);
 return section;
}

export function installSecondaryPages(){
 const find=(selector:string)=>document.querySelector<HTMLElement>(selector);
 const all=(selector:string)=>Array.from(document.querySelectorAll<HTMLElement>(selector));
 const doc=find('#documentBoxBody')!;
 const file=doc.querySelector<HTMLElement>('.box-actions:has([data-action=save])')!;
 for(const [action,target] of [['new','ihStart'],['open','ihNavWorks']] as const){
   const b=file.querySelector<HTMLButtonElement>('[data-action='+action+']')!;
   delete b.dataset.action;b.onclick=()=>document.getElementById(target)?.click();
 }
 for(const b of file.querySelectorAll('button')){
   if(!b.querySelector('svg'))continue;
   b.title=b.ariaLabel=b.textContent!.trim();
   for(const node of [...b.childNodes])if(node.nodeType===Node.TEXT_NODE)node.remove();
 }
 file.classList.add('fileShortcuts');doc.prepend(file);
 disclosure('作品情報・サイズ',[find('#documentBoxBody>.box-actions:not(.fileShortcuts)')]);
 const extras=all('#documentBoxBody>details:not(.fine-controls)');
 const expand=document.createElement('button');expand.type='button';expand.className='docTools';
 expand.textContent='その他の道具';expand.ariaExpanded='false';
 expand.onclick=()=>{expand.ariaExpanded=String(expand.ariaExpanded!=='true');};
 extras[0]?.before(expand);
 const nav=find('#navigatorBoxBody')!;
 disclosure('グリッド・繰り返し',Array.from(nav.children).filter(node=>!node.matches('.box-actions,output,#selectionStatus')));
 disclosure('読み込み・管理',[find('.c05-asset-actions')]);
 disclosure('表示・配置',[find('.c05-reference-actions'),find('.c05-reference-native-mode'),find('.c05-reference-mode-help')]);
 disclosure('記録・編集',all('.c04-simple-macros > :is(input[type=text],input:not([type]),.c04-macro-steps,.c04-macro-add)'));
 disclosure('作業画面の幅',all('#workspaceBoxBody > :is(.width-control,.box-actions,#hideWorkspace)'));
 const inspector=find('#inspectorBoxBody .unavailable');
 if(inspector){
   const select=document.createElement('button');
   select.type='button';select.innerHTML=icon('selection')+' 範囲を選択';
   select.onclick=()=>find('#selection')?.click();
   const pick=document.createElement('button');pick.type='button';pick.innerHTML=icon('pick')+' 絵から選ぶ';
   pick.onclick=()=>find('#studioPick')?.click();inspector.replaceWith(select,pick);
 }
 const palette=find('#colorPaletteScreen .color-add-button');
 if(palette){palette.title=palette.ariaLabel='現在色を登録';palette.innerHTML=icon('plus');}
 const manage=find('#colorPaletteTools > summary');
 if(manage){manage.title=manage.ariaLabel='パレット管理';manage.innerHTML=icon('more');}
 const layers=find('#layerPage .layer-blend-fields');
 if(layers){
   const caption=document.createElement('span');caption.className='blendCaption';caption.textContent='合成モード';
   layers.prepend(caption);
 }
}
