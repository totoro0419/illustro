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
 for(const [action,label,target] of [
   ['new','新規','ihStart'],['open','マイ作品','ihNavWorks'],
   ['save','作品保存',null],['exportImage','書き出し',null]
 ] as const){
   const b=file.querySelector<HTMLButtonElement>('[data-action='+action+']')!;
   if(target){
     delete b.dataset.action;
     b.onclick=()=>document.getElementById(target)?.click();
   }
   b.title=b.ariaLabel=action==='open'?'マイ作品':b.textContent!.trim();
   const caption=document.createElement('span');caption.textContent=label;
   b.replaceChildren(b.querySelector('svg')!,caption);
 }
 file.classList.add('fileShortcuts');doc.prepend(file);
 const actions=find('#documentBoxBody>.box-actions:not(.fileShortcuts)')!;
 actions.classList.add('documentCommands');
 const size=document.createElement('div');size.id='artworkDimensions';
 actions.before(size);
 for(const [id,label,hint] of [
   ['canvasResizeStart','キャンバスサイズ','絵の大きさを保つ'],
   ['imageResizeStart','画像サイズ','絵ごと拡大・縮小']
 ] as const){
   const b=find('#'+id)!;
   b.classList.add('resizeCommand');
   b.title=b.textContent!.trim();
   const note=document.createElement('small');note.textContent=hint;
   const name=document.createElement('span');name.textContent=label;
   b.replaceChildren(name,note);
 }
 const tools=document.createElement('h3');
 tools.className='docTools';tools.textContent='道具一覧';
 actions.after(tools);
 const nav=find('#navigatorBoxBody')!;
 // Use the actual controls in the navigator instead of additional proxy buttons.
 nav.querySelectorAll('[data-action=view100],[data-action=actualPixels]').forEach(b=>b.remove());
 const grid=disclosure('グリッド・繰り返し',Array.from(nav.children).filter(node=>!node.matches('.box-actions,output,#selectionStatus')));
 if(grid)grid.open=true;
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
 if(palette)palette.title=palette.ariaLabel='現在色を登録';
 const manage=find('#colorPaletteTools > summary');
 if(manage){manage.title=manage.ariaLabel='パレット管理';manage.innerHTML=icon('more');}
 const layers=find('#layerPage .layer-blend-fields');
 if(layers){
   const caption=document.createElement('span');caption.className='blendCaption';caption.textContent='合成モード';
   layers.prepend(caption);
 }
}
