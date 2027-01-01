import {isTextEditingTarget as editing} from '../ui/editingTarget';
import {accessReason,explainAccess,reportAccess} from '../ui/accessReasons';
/** C06 explicit copy/cut/paste controls; no duplicate drawing renderer. */
import {ArtworkClipboard} from './clipboard';
import type {BrushSurface} from '../brushSurface';
export type ClipboardUI=Readonly<{refresh:()=>void;clipboard:ArtworkClipboard}>;
type Actions=Readonly<{
  canEdit:()=>boolean;
  hasSelection:()=>boolean;
  copy:(merged:boolean,selection:boolean,embedFonts?:boolean)=>Promise<void>;
  copyGroup:(embedFonts?:boolean)=>Promise<void>;
  cut:()=>Promise<void>;
  duplicate:()=>Promise<void>;
  paste:(placement:'auto'|'center'|'original'|Readonly<{x:number;y:number;confirmed?:true}>,current?:boolean)=>Promise<void>;
  getView:()=>Readonly<{drawing:BrushSurface;width:number;height:number}>|null;
  exportPng:()=>Promise<void>;
  importFile:(file:File)=>Promise<void>;
  readSystem:()=>Promise<void>;
  writeSystem:()=>Promise<void>;
}>;
export function installClipboardPanel(actions:Actions,clipboard:ArtworkClipboard):ClipboardUI{
  const host=document.getElementById('documentBoxBody');
  if(!host)return {refresh:()=>{},clipboard};
  const panel=document.createElement('details');panel.className='c06-clipboard-panel';panel.dataset.toolPanel='selection';panel.id='clipboardOptions';
  const summary=document.createElement('summary');summary.textContent='コピー・切り取り・貼り付け';
  const intro=document.createElement('p');intro.textContent='複製は新規レイヤーに、貼り付けは下の指定先に置きます。';
  const commands=document.createElement('div');commands.className='clipboard-command-groups';
  function createGroup(title:string){
    const group=document.createElement('fieldset');
    group.className='c06-clipboard-grid';
    const caption=document.createElement('legend');caption.textContent=title;
    group.append(caption);commands.append(group);
    return group;
  }
  const copyGroup=createGroup('コピーする範囲');
  const pasteGroup=createGroup('貼り付け');
  const exchangeGroup=createGroup('端末・ファイル');
  const embedLabel=document.createElement('label'),embedFonts=document.createElement('input');
  embedFonts.type='checkbox';
  embedLabel.append(embedFonts,' 文字レイヤーのコピーにフォントも含める（作品に同梱できるフォントのみ）');
  embedLabel.className='clipboard-format-option';
  const imageFile=document.createElement('input');imageFile.type='file';imageFile.id='c06ClipboardFile';imageFile.hidden=true;
  imageFile.accept='image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';
  const message=document.createElement('output');message.setAttribute('role','status');
  const description=document.createElement('small');
  const buttons=new Map<string,HTMLButtonElement>();
  let busy=false;
  const make=(group:HTMLElement,id:string,label:string,callback:()=>Promise<void>)=>{
    const control=document.createElement('button');control.type='button';control.textContent=label;control.id=id;
    control.onclick=async()=>{
      if(control.disabled||busy)return;
      busy=true;refresh();message.textContent=label+'…';
      try{await callback();message.textContent=id==='c06ImportImage'?'画像ファイルを選んでください。':label+' を実行しました。';}
      catch(error){message.textContent=error instanceof Error?error.message:String(error);const status=document.getElementById('status');if(status)status.textContent=message.textContent;}
      finally{busy=false;refresh();}
    };
    buttons.set(id,control);group.append(control);
  };
  make(copyGroup,'c06CopySelection','選択範囲をコピー',()=>actions.copy(false,true));
  make(copyGroup,'c06CopyLayer','レイヤー全体をコピー',()=>actions.copy(false,false,embedFonts.checked));
  make(copyGroup,'c06CopyGroup','現在のグループをコピー',()=>actions.copyGroup(embedFonts.checked));
  make(copyGroup,'c06CopyMerged','見えている絵をコピー',()=>actions.copy(true,false));
  make(copyGroup,'c06CopyMergedSelection','選択範囲の見た目をコピー',()=>actions.copy(true,true));
  make(copyGroup,'c06CutSelection','選択範囲を切り取る',actions.cut);
  copyGroup.append(embedLabel);
  make(copyGroup,'c06Duplicate','選択範囲を複製',actions.duplicate);
  const destination=document.createElement('button');destination.type='button';destination.id='pasteDestination';
  let current=false;
  try{current=localStorage.getItem('illustro.paste.destination')==='current';}catch{}
  function reflect(){
    destination.textContent=current?'貼り付け先　現在のレイヤー':'貼り付け先　新規レイヤー';
    destination.ariaPressed=String(current);
  }
  destination.onclick=()=>{
    current=!current;reflect();
    try{localStorage.setItem('illustro.paste.destination',current?'current':'new');}catch{}
  };
  reflect();pasteGroup.append(destination);
  make(pasteGroup,'c06Paste','貼り付け',()=>actions.paste('auto',current));
  make(pasteGroup,'c06PasteCenter','中央に貼り付け',()=>actions.paste('center',current));
  make(pasteGroup,'c06PasteInPlace','元の位置に貼り付け',()=>actions.paste('original',current));
  const previewButton=document.createElement('button');
  previewButton.type='button';previewButton.id='c06PastePreview';
  previewButton.textContent='位置を見ながら貼り付け';
  pasteGroup.append(previewButton);buttons.set(previewButton.id,previewButton);
  make(exchangeGroup,'c06CopyPng','コピーをPNGで取り出す',actions.exportPng);
  make(exchangeGroup,'c06ImportImage','画像ファイルを貼り付け用に読む',async()=>imageFile.click());
  make(exchangeGroup,'c06SystemCopy','端末へ画像をコピー',actions.writeSystem);
  make(exchangeGroup,'c06SystemPaste','端末から画像を読む',actions.readSystem);
  let placementOverlay:HTMLElement|null=null;
  let placementWorking=false;
  let placementCleanup:(()=>void)|null=null;
  function closePlacement(){
    const cleanup=placementCleanup;placementCleanup=null;
    cleanup?.();
    placementOverlay?.remove();
    placementOverlay=null;
    previewButton.disabled=busy||!clipboard.hasContent||!actions.canEdit();
  }
  function beginPlacement(){
    if(busy)return;
    if(placementOverlay){closePlacement();return;}
    const surface=document.querySelector<HTMLElement>('.surface'),view=actions.getView();
    const item=clipboard.preview();
    if(!surface||!view||!item||!actions.canEdit())return;
    const originalId=clipboard.snapshotId,previewName=item.sourceName,previewEditable=item.editable;
    let x=Math.round((view.width-item.width)/2),y=Math.round((view.height-item.height)/2);
    let working=false,frame=0,placementError='';
    const overlay=document.createElement('section');overlay.className='c06-placement-preview';
    // The BrushSurface uses this selector to ignore overlay pointer gestures.
    overlay.setAttribute('data-canvas-no-input','');
    overlay.setAttribute('role','group');
    overlay.setAttribute('aria-label','貼り付ける画像の位置を決める');
    const image=document.createElement('canvas');image.className='c06-placement-image';
    image.width=item.previewWidth;image.height=item.previewHeight;
    image.style.width=item.width+'px';image.style.height=item.height+'px';
    if(item.pixels){
      const context=image.getContext('2d');
      context?.putImageData(new ImageData(new Uint8ClampedArray(item.pixels),item.previewWidth,item.previewHeight),0,0);
    }else{
      const context=image.getContext('2d');
      if(context){context.fillStyle='#75baf255';context.fillRect(0,0,image.width,image.height);}
    }
    const bar=document.createElement('div');bar.className='c06-placement-toolbar';
    const caption=document.createElement('output');caption.setAttribute('role','status');caption.textContent='画像をドラッグ、またはキャンバスの空白をタップして貼り付け位置を指定してください。';
    const commit=document.createElement('button'),cancel=document.createElement('button');
    commit.type=cancel.type='button';commit.textContent='この位置に確定';cancel.textContent='取り消す';
    bar.append(caption,commit,cancel);overlay.append(image,bar);surface.append(overlay);
    placementOverlay=overlay;
    for(const name of ['pointerdown','pointermove','pointerup','pointercancel'] as const)
      overlay.addEventListener(name,event=>event.stopPropagation());
    function position(){
      const live=actions.getView();
      if(!live||live.drawing!==view!.drawing||!placementOverlay||clipboard.snapshotId!==originalId||(!working&&!actions.canEdit())){
        closePlacement();return;
      }
      const base=live.drawing.documentToScreen({x,y});
      const alongX=live.drawing.documentToScreen({x:x+1,y});
      const alongY=live.drawing.documentToScreen({x,y:y+1});
      const matrix='matrix('+[
        alongX.x-base.x,alongX.y-base.y,alongY.x-base.x,alongY.y-base.y,
        base.x,base.y
      ].join(',')+')';
      if(image.style.transform!==matrix)image.style.transform=matrix;
      const label=previewName+' · X '+x+' / Y '+y+
        (previewEditable?' · 編集できるレイヤーの配置案':' · 半透明の配置案');
      const text=working?'貼り付けを処理しています…':placementError||label;
      if(caption.textContent!==text)caption.textContent=text;
    }
    const tick=()=>{
      if(placementOverlay!==overlay)return;
      position();
      if(placementOverlay===overlay)frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    const cleanup=()=>closePlacement();
    const keyGuard=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&placementOverlay===overlay&&!working&&!document.querySelector('dialog[open]')){
        event.preventDefault();event.stopPropagation();cleanup();
      }
    };
    document.addEventListener('keydown',keyGuard,true);
    // Tap anywhere outside the preview to center it there without editing the artwork.
    // Capture input before BrushSurface so the placement cannot paint a stroke.
    const relocate=(event:PointerEvent)=>{
      if(placementOverlay!==overlay||working||event.button!==0)return;
      const target=event.target;
      if(!(target instanceof Node)||!surface.contains(target))return;
      if(target instanceof Element&&target.closest('.c06-placement-toolbar,.c06-placement-image'))return;
      const live=actions.getView();if(!live)return;
      const rect=surface.getBoundingClientRect();
      const at=live.drawing.screenToDocument({x:event.clientX-rect.left,y:event.clientY-rect.top});
      placementError='';
      x=Math.round(at.x-item.width/2);
      y=Math.round(at.y-item.height/2);
      event.preventDefault();event.stopImmediatePropagation();
      position();
    };
    // Document-capture fires before BrushSurface's surface listener, even if
    // the latter registered first. No accidental raster stroke can begin.
    document.addEventListener('pointerdown',relocate,true);
    placementCleanup=()=>{
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown',keyGuard,true);
      document.removeEventListener('pointerdown',relocate,true);
    };
    let drag:{id:number;screen:{x:number;y:number};x:number;y:number}|null=null;
    image.addEventListener('pointerdown',event=>{
      if(event.button!==0||working)return;
      event.preventDefault();event.stopPropagation();
      const live=actions.getView();if(!live)return;
      const rect=surface.getBoundingClientRect();
      drag={id:event.pointerId,screen:live.drawing.screenToDocument({
        x:event.clientX-rect.left,y:event.clientY-rect.top
      }),x,y};
      image.setPointerCapture(event.pointerId);
    });
    image.addEventListener('pointermove',event=>{
      if(!drag||drag.id!==event.pointerId||working)return;
      event.preventDefault();event.stopPropagation();
      const live=actions.getView();if(!live)return;
      const rect=surface.getBoundingClientRect();
      const next=live.drawing.screenToDocument({x:event.clientX-rect.left,y:event.clientY-rect.top});
      placementError='';
      x=drag.x+Math.round(next.x-drag.screen.x);
      y=drag.y+Math.round(next.y-drag.screen.y);
      position();
    });
    const endDrag=(event:PointerEvent)=>{
      if(drag?.id!==event.pointerId)return;
      event.preventDefault();event.stopPropagation();drag=null;
    };
    image.addEventListener('pointerup',endDrag);
    image.addEventListener('pointercancel',endDrag);
    image.addEventListener('lostpointercapture',endDrag);
    image.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();});
    cancel.onclick=cleanup;
    commit.onclick=async()=>{
      if(working)return;
      if(clipboard.snapshotId!==originalId||actions.getView()?.drawing!==view!.drawing||!actions.canEdit()){
        cleanup();message.textContent='コピー元や作品が変わったため、貼り付けを中止しました。';return;
      }
      working=placementWorking=true;busy=true;placementError='';commit.disabled=cancel.disabled=true;refresh();position();
      try{
        await actions.paste({x,y,confirmed:true},current);
        message.textContent='選んだ位置に画像を貼り付けました。';
        cleanup();refresh();
      }catch(error){
        placementError=error instanceof Error?error.message:String(error);
        message.textContent=placementError;
      }finally{
        working=placementWorking=false;busy=false;commit.disabled=cancel.disabled=false;refresh();
        if(placementOverlay===overlay)position();
      }
    };
    position();
  }
  previewButton.onclick=beginPlacement;
  imageFile.onchange=()=>{
    const file=imageFile.files?.[0];imageFile.value='';if(!file||busy)return;
    busy=true;refresh();message.textContent='画像を読み込んでいます…';
    void actions.importFile(file).then(()=>{message.textContent='画像を読み込みました。貼り付けできます。';})
      .catch(error=>{message.textContent=error instanceof Error?error.message:String(error);})
      .finally(()=>{busy=false;refresh();});
  };
  const noClipboard={message:'先にコピーするか、画像を読み込んでください',action:{id:'c06ImportImage',label:'画像を選ぶ'}};
  const noSelection={message:'選択範囲がありません',action:{id:'selection',label:'範囲を選ぶ'}};
  const processing={message:'前の操作を反映しています'};
  for(const [id,button] of buttons)explainAccess(button,()=>{
    if(busy||!actions.canEdit())return processing;
    if((id==='c06CopyPng'||id==='c06SystemCopy')&&clipboard.summary?.group)return {message:'画像にするには「見えている絵をコピー」を選んでください'};
    if(id.startsWith('c06Paste')||id==='c06CopyPng'||id==='c06SystemCopy')return noClipboard;
    return noSelection;
  });
  function refresh(){
    const ready=actions.canEdit(),selected=actions.hasSelection(),has=clipboard.hasContent;
    if(placementOverlay&&(!has||(!ready&&!placementWorking)))closePlacement();
    const current=clipboard.summary;
    const disable=(node:HTMLButtonElement|HTMLInputElement|null,value:boolean)=>{
      if(node&&node.disabled!==value)node.disabled=value;
    };
    disable(embedFonts,busy||!ready);
    for(const [id,button] of buttons)disable(button,busy||!ready||
      (!!current?.group&&(id==='c06CopyPng'||id==='c06SystemCopy'))||(
      (id==='c06Duplicate'||id==='c06CopySelection'||id==='c06CopyMergedSelection'||id==='c06CutSelection')&&!selected
    )||((id==='c06PasteCenter'||id==='c06Paste'||id==='c06PasteInPlace'||id==='c06PastePreview'||id==='c06CopyPng'||id==='c06SystemCopy')&&!has));
    for(const [command,id] of [['duplicateSelection','c06Duplicate'],['pasteSelection','c06Paste'],['copySelection','c06CopySelection'],['cutSelection','c06CutSelection']] as const){
      const b=document.querySelector<HTMLButtonElement>('#studioSelection [data-command="'+command+'"]');
      disable(b,!!buttons.get(id)?.disabled);
      const extra=document.querySelector<HTMLButtonElement>('#selectionOther [data-command="'+command+'"]');
      disable(extra,!!buttons.get(id)?.disabled);
    }
    let summaryText=current?
      'コピー済み：'+current.name+' · '+current.width+'×'+current.height+'px'+(current.selected?' · 選択範囲':current.editable?` · 編集できるレイヤー ${current.editable} 枚`:''):
      'まだコピーした画像はありません。';
    const view=ready?actions.getView():null;
    if(current&&view&&(current.width>view.width||current.height>view.height)){
      summaryText+=current.editable?' · 編集できる内容を保つにはコピー元以上の大きさの作品が必要です。':' · はみ出す部分は貼り付け時に確認します。';
    }
    if(description.textContent!==summaryText)description.textContent=summaryText;
  }
  panel.append(summary,intro,description,commands,imageFile,message);host.append(panel);
  // Native paste events carry OS images without an extra clipboard permission
  // prompt. The editor's own copied pixels remain a fallback when no file
  // is present. Text inputs and dialogs keep their normal browser behavior.
  document.addEventListener('paste',event=>{
    if(!panel.isConnected||!actions.canEdit()||editing(event.target)||
      document.querySelector('dialog[open]'))return;
    const file=Array.from(event.clipboardData?.items??[])
      .filter(item=>item.kind==='file'&&item.type.startsWith('image/'))
      .map(item=>item.getAsFile()).find((item):item is File=>item!==null);
    if(file){
      event.preventDefault();
      if(busy)return;
      busy=true;refresh();message.textContent='端末から画像を読み込んでいます。';
      void actions.importFile(file).then(()=>actions.paste('auto',current))
        .then(()=>{message.textContent='端末の画像を新しいレイヤーへ貼り付けました。';})
        .catch(error=>{message.textContent=error instanceof Error?error.message:String(error);})
        .finally(()=>{busy=false;refresh();});
    }else if(clipboard.hasContent){
      event.preventDefault();
      if(busy)reportAccess(processing);else buttons.get('c06Paste')?.click();
    }else reportAccess(noClipboard);
  },{capture:true});
  // Keep standard text editing intact, including on Home and in dialogs.
  document.addEventListener('keydown',event=>{
    if(!panel.isConnected||!actions.canEdit()||editing(event.target)||event.altKey||!(event.ctrlKey||event.metaKey)||
      document.querySelector('dialog[open]'))return;
    const code=event.key.toLowerCase();
    // Ctrl/⌘+V must reach the native paste event to see OS clipboard images.
    if(code==='v')return;
    if(code==='c'||code==='x'){
      event.preventDefault();
      const target=code==='c'?(actions.hasSelection()?'c06CopySelection':'c06CopyLayer'):'c06CutSelection';
      const button=buttons.get(target);
      if(button?.disabled)reportAccess(accessReason(button));else button?.click();
    }
  },{capture:true});
  refresh();
  return {refresh,clipboard};
}
