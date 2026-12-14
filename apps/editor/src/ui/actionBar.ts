import {icon,type IconName} from './icons';
import type {ShellControl} from './shellBehavior';
import './actionBar.css';
import {installCornerActions} from './cornerActions';

const el=(id:string)=>document.getElementById(id)!;
function button(label:string,glyph:IconName,run:()=>void){
 const b=document.createElement('button');
 b.type='button';b.title=label;b.setAttribute('aria-label',label);
 b.innerHTML=icon(glyph)+'<span>'+label+'</span>';b.onclick=run;
 return b;
}
const actions=[
 ['paint','描く','brush'],['erase','消す','eraser'],['smartFill','塗る','smartFill'],
 ['selection','囲む','selectLasso'],['shapes','形を作る','shape'],['adjust','整える','effects'],
] as const;

export function installActionBar(shell:ShellControl,api:{
 run:(id:string)=>void;
 read:()=>{ready:boolean;name:string;target:string;parent:string;tool:string;brush:string;stroke:boolean;fill:string|null;pending:boolean};
}){
 document.body.classList.add('studio');
 const top=document.querySelector<HTMLElement>('.topbar')!,canvas=el('canvasArea');
 const group=document.createElement('nav');group.id='studioActions';group.ariaLabel='制作';
 const dismiss=button('パネルを閉じる','close',()=>shell.close());
 dismiss.id='studioDismiss';
 const tabs=actions.map(([id,label,glyph])=>{
   const b=button(label,glyph,()=>api.run(id));b.dataset.actionId=id;group.append(b);return b;
 });
 const title=el('fileActionsOpen').querySelector('span')!;
 const state=document.createElement('small');state.id='studioSave';state.role='status';
 const save=el('saveState');
 let timeout=0,lastStep='';
 const mirror=()=>{
  const step=save.dataset.step??(save.dataset.saving==='true'?'保存中':'');
  if(step!==lastStep){
    window.clearTimeout(timeout);lastStep=step;
    if(step)timeout=window.setTimeout(()=>{
      state.textContent=step+'・時間がかかっています';
      state.title=state.textContent;
    },12000);
    state.textContent=step;
  }
  if(!step&&state.textContent!==save.textContent)state.textContent=save.textContent;
  if(state.title!==state.textContent)state.title=state.textContent??'';
 };
 new MutationObserver(mirror).observe(save,{childList:true,attributes:true,attributeFilter:['data-saving','data-step']});mirror();
 el('fileActionsOpen').append(state);
 const fileCommand=(label:string,glyph:IconName,id:string)=>button(label,glyph,()=>{
   el('fileActions').hidePopover();
   api.run(id);
 });
 el('fileDocumentInfo').after(fileCommand('作業時間','history','workTime'));
 el('exportImage').after(fileCommand('複数の作品を一括出力','export','batch'));
 const fullscreen=el('c04FullscreenToggle');
 const toggleScreen=button(fullscreen.textContent!,'zoom',()=>fullscreen.click());
 const syncScreen=()=>{
   toggleScreen.querySelector('span')!.textContent=toggleScreen.title=toggleScreen.ariaLabel=fullscreen.textContent!;
 };
 new MutationObserver(syncScreen).observe(fullscreen,{childList:true});
 el('navigatorBoxBody').querySelector('.box-actions')?.append(toggleScreen);
 const settings=button('設定','settings',()=>shell.openBox('workspaceBox'));settings.id='studioSettings';
 const output=button('出力','document',()=>api.run('export'));
 output.id='studioExport';
 top.querySelector('.top-spacer')!.before(group);
 const search=el('commandSearchOpen');search.textContent='機能を探す';search.ariaLabel='全機能検索';
 el('save').after(output,settings);
 const objects=document.createElement('div');objects.id='studioTarget';
 const target=button('レイヤー','layers',()=>shell.setLayerPage(true));
 target.id='studioLayerTarget';
 const preview=document.createElement('canvas');
 preview.width=preview.height=96;preview.id='studioLayerThumb';
 preview.setAttribute('aria-hidden','true');preview.hidden=true;
 target.prepend(preview);
 const zoom=button('100%','zoom',()=>shell.openBox('navigatorBox'));
 zoom.id='studioZoom';zoom.title='表示倍率と回転';
 const pick=button('絵から選ぶ','selection',()=>api.run('pick'));pick.id='studioPick';
 const stroke=button('この一筆','brush',()=>api.run('stroke'));stroke.id='studioStroke';
 const color=button('色','color',()=>shell.openBox('colorBox'));
 color.querySelector('svg')?.replaceWith(Object.assign(document.createElement('i'),{className:'current-color'}));
 const panels=button('パネル','workspace',()=>shell.openBox(''));
 objects.append(target,pick,stroke,color,button('資料','reference',()=>api.run('reference')),panels,search,zoom,el('c04FocusToggle'));
 const utility=document.querySelector('.fixed-workspace-actions')!;

 // Preserve the original buttons and their event bindings; move them to their own destinations.
 const layerShortcut=el('layer');
 layerShortcut.classList.add('tool-button');
 const layerCaption=document.createElement('span');layerCaption.className='tool-caption';layerCaption.textContent='レイヤー';layerShortcut.append(layerCaption);
 el('allFeatures').before(layerShortcut);
 installCornerActions(utility as HTMLElement);
 objects.append(button('素材','all',()=>api.run('assets')),button('操作セット','settings',()=>api.run('automation')),button('履歴','history',()=>api.run('history')));
 canvas.prepend(objects);
 const controls=document.querySelector<HTMLElement>('.drawing-controls')!;
 const brush=button('ブラシ','brush',()=>shell.openBox('brushBox'));brush.id='studioBrush';
 const context=document.createElement('div');context.id='studioContext';
 controls.prepend(brush,context);
 const tabsPanel=el('rightDock').querySelector('.workspace-tabs')!;
 const expand=button('広げる','workspace',()=>{
   const full=el('rightDock').classList.toggle('studio-expanded');
   expand.querySelector('span')!.textContent=full?'縮める':'広げる';
   expand.ariaPressed=String(full);
 });
 expand.id='studioExpand';tabsPanel.append(dismiss,expand);
 const back=button('戻す','back',()=>shell.openBox('colorBox'));
 back.id='studioBack';tabsPanel.append(back);
 const detail=button('調整','settings',()=>api.run('detail'));
 controls.append(detail);
 detail.id='studioDetail';
 const barItems:Record<string,[string,IconName,string][]>={
   smartFill:[['自動','smartFill','auto'],['一面','color','single'],['横切り','brush','cross'],['囲い','selectLasso','loop'],['境界を直す','guide','repair'],['範囲へ','selection','mask'],['動かす','move','moveFill'],['影','layers','shade'],['光','layers','light'],['色を流す','color','pour']],
   selection:[['解除','close','clear'],['反転','selection','invert'],['移動','move','move'],['変形','transform','transform'],['コピー','layers','copySelection'],['切り取り','selection','cutSelection'],['すべて選ぶ','selectRectangle','all'],['選択を戻す','undo','undoSelection'],['やり直す','redo','redoSelection']],
   shapes:[['図形','shape','shapes'],['グラデーション','color','gradient'],['直線','guide','straight'],['定規','guide','rulers'],['文字','document','text'],['ベクター','brush','vector'],['登録済み','all','presets']],
   adjust:[['フィルター','effects','filters'],['調整レイヤー','layers','colorAdjustment'],['階調配色','color','gradientMap'],['変形','transform','transform'],['移動','move','move'],['混色','smudge','smudge'],['履歴','history','history']],
 };
 let previous='';
 const render=()=>{
   const s=api.read();
   const tool=['move','transform','smudge'].includes(s.tool)?'adjust':s.tool==='rulers'?'shapes':s.tool;
   const key=JSON.stringify(s);if(previous===key)return;previous=key;
   title.textContent=s.name;target.querySelector('span')!.textContent=s.target;
   target.title=target.ariaLabel='描画先を変更　'+(s.parent?s.parent+' / ':'')+s.target;
   brush.querySelector('span')!.textContent=s.brush;
   output.disabled=pick.disabled=!s.ready;stroke.hidden=!s.stroke;
   tabs.forEach(b=>{b.disabled=!s.ready;b.ariaPressed=String(b.dataset.actionId===tool);});
   if(controls.dataset.action!==tool){
     controls.dataset.action=tool;
     if(tool==='selection')canvas.insertBefore(context,objects);
     else brush.after(context);
     const items=barItems[tool]??[['採色','eyedropper','eyedropper'],['配色を拾う','color','trail'],['直線','guide','straight'],['定規','guide','rulers']] as const;
     const choices:[string,IconName,string][]=tool==='smartFill'?[['適用','smartFill','commitFill'],['取消','close','cancelFill'],...items]:[...items];
     context.replaceChildren(...choices.map(([name,glyph,id])=>{
       const b=button(name,glyph,()=>api.run(id));b.dataset.command=id;if(id==='straight')b.ariaPressed=String((el('guideEnabled') as HTMLInputElement).checked);return b;
     }));
     controls.classList.toggle('studio-alternate',!!barItems[tool]);
     controls.scrollLeft=0;
   }
   if(tool==='smartFill'){
     for(const b of context.querySelectorAll<HTMLButtonElement>('button')){
       const id=b.dataset.command!;
       if(['single','loop','cross','auto'].includes(id))b.ariaPressed=String(id===s.fill);
       if(id==='commitFill'||id==='cancelFill'){
         if(b.hidden&&s.pending)controls.scrollLeft=0;
         b.hidden=!s.pending;
       }
     }
   }
 };
 let frame=0;
 const refresh=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;render();});};
 new MutationObserver(refresh).observe(el('rightDock'),{attributes:true,attributeFilter:['data-panel']});
 new MutationObserver(refresh).observe(el('canvas'),{attributes:true,attributeFilter:['data-revision-id','data-document-id']});
 render();return refresh;
}
