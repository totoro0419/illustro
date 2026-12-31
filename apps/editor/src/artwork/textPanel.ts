import {cue} from '../ui/flowMotion';
import {editSession} from '../ui/editSession';
import {toolDetails} from '../ui/toolDetails';
import {disclosure} from '../ui/progressive';
import {toolConfirmation} from '../ui/toolConfirmation';
import {appConfirm} from '../ui/appDialogs';
import {mapArtworkPoint,inverseArtworkAffine,validateEditableArtwork,type EditableText,type LayerId,type TextStyleRange} from '@illustro/core';
import {ensureFont,fontAssets,fontFamily,fontOutlineCapability,importFont,outlineText} from './fonts';
import {runArtwork} from './run';
import {layoutEditableText} from './textLayout';
import {applyTextSelectionStyle,layoutStyledText,rebaseTextStyles,textCanvasFont,type TextStylePatch} from './textStyles';
import {button,labelledField,locate,numberField,paintPreview,selectField,type ArtworkActions} from './tools';

export function installTextPanel(host:HTMLElement,api:ArtworkActions){
  const panel=document.createElement('details');panel.className='c06-clipboard-panel';panel.dataset.studioPanel=panel.dataset.toolPanel='text';
  const title=document.createElement('summary');title.textContent='文字';
  const controls=document.createElement('div'),actions=document.createElement('div');
  controls.className=actions.className='c06-clipboard-grid';
  const status=document.createElement('output');status.setAttribute('role','status');
  const preview=document.createElement('canvas');preview.hidden=true;preview.style.maxWidth='100%';
  const originalPreview=document.createElement('canvas');originalPreview.hidden=true;originalPreview.style.maxWidth='100%';
  const previewCaption=document.createElement('output');previewCaption.setAttribute('role','status');
  const overflowWarning=document.createElement('output');overflowWarning.setAttribute('role','status');
  const text=document.createElement('textarea');text.rows=4;text.maxLength=8192;labelledField(controls,'文字を入力',text);
  const x=numberField(controls,'配置 X',0,-8192,16384,.5),y=numberField(controls,'配置 Y',0,-8192,16384,.5);
  const size=numberField(controls,'文字サイズ（px）',48,1,4096,.5);
  const align=selectField(controls,'横書きの揃え方',[['left','左'],['center','中央'],['right','右']] as const);
  const spacing=numberField(controls,'文字間隔（px）',0,-4096,4096,.5);
  const lineHeight=numberField(controls,'行間（文字サイズに対する倍率）',1.25,.2,8,.05);
  const boxWidth=numberField(controls,'文字枠の幅（px、0で制限なし）',0,0,32768,1);
  const boxHeight=numberField(controls,'文字枠の高さ（px、0で制限なし）',0,0,32768,1);
  const frameNote=document.createElement('small');
  frameNote.textContent='枠に合わせて自動改行します。枠に入りきらない文字も文章データには残ります。';
  controls.append(frameNote);
  const direction=selectField(controls,'文字の向き',[['horizontal','横書き'],['vertical','縦書き']] as const);
  const combineDigits=document.createElement('input');combineDigits.type='checkbox';
  labelledField(controls,'縦書きの2桁数字を横に並べる',combineDigits);
  const color=document.createElement('input');color.type='color';labelledField(controls,'文字の色',color);
  const partial=document.createElement('details');
  const partialSummary=document.createElement('summary');
  partialSummary.textContent='選択した文字だけ書式を変える';
  const partialControls=document.createElement('div');partialControls.className='c06-clipboard-grid';
  const partialColor=document.createElement('input');partialColor.type='color';
  labelledField(partialControls,'選択部分の色',partialColor);
  const partialSize=numberField(partialControls,'選択部分の文字サイズ（px）',48,1,4096,.5);
  const partialFamily=selectField(partialControls,'選択部分の書体',[
    ['sans-serif','ゴシック'],['serif','明朝'],['monospace','等幅']
  ] as const);
  const partialActions=document.createElement('div');partialActions.className='c06-clipboard-grid';
  const partialMessage=document.createElement('output');partialMessage.setAttribute('role','status');
  partial.append(partialSummary,partialControls,partialActions,partialMessage);
  controls.append(partial);
  const family=selectField(controls,'フォント',[]);
  const systemFont=selectField(controls,'端末のフォント',[
    ['sans-serif','ゴシック'],['serif','明朝'],['monospace','等幅']
  ] as const);
  const embed=document.createElement('input');embed.type='checkbox';labelledField(controls,'共有が許可されたフォントを作品ファイルに同梱',embed);
  const layout=disclosure('字間・行間・配置',[x,y,align,spacing,lineHeight,boxWidth,boxHeight,direction,combineDigits].map(input=>input.parentElement));
  if(layout){layout.append(frameNote);controls.append(layout,partial);}
  const missing=document.createElement('output');missing.setAttribute('role','status');
  const file=document.createElement('input');file.type='file';file.hidden=true;file.accept='.ttf,.otf,.woff,.woff2';
  let fontId='',editing:LayerId|undefined,previewRequest=0,initialized=false,composing=false,previewScheduled=false;
  let styleRanges:TextStyleRange[]=[],previousText='';
  const compatibility=document.createElement('output');compatibility.setAttribute('role','status');

  // The text itself is the specimen. Only fetch imported faces as their rows come into view.
  const fonts=document.createElement('div');fonts.className='art-fonts';fonts.role='group';fonts.ariaLabel='書体';
  const visibleFaces=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting&&fonts.contains(entry.target)){
      const row=entry.target as HTMLButtonElement;
      visibleFaces.unobserve(row);
      const id=row.dataset.fontAsset!;
      void ensureFont(id).then(()=>{
        if(fonts.contains(row))row.querySelector('span')!.style.fontFamily='"'+fontFamily(id)+'"';
      },()=>{row.querySelector('span')!.textContent='読み込み不可';row.disabled=true;});
    }
  });
  let lastSample='';
  function syncSpecimens(){
    const sample=Array.from(text.value.trim().slice(0,128)).slice(0,32).join('')||'あいう Aa 12';
    for(const row of fonts.querySelectorAll('button')){
      row.ariaPressed=String(fontId?row.dataset.fontAsset===fontId:row.dataset.systemFont===systemFont.value);
      if(lastSample!==sample&&!row.disabled)row.querySelector('span')!.textContent=sample;
    }
    lastSample=sample;
  }
  function populateFonts(){
    visibleFaces.disconnect();fonts.replaceChildren();lastSample='';
    for(const source of [systemFont,family])for(const option of source.options){
      if(!option.value)continue;
      const row=document.createElement('button');row.type='button';
      row.title=row.ariaLabel=option.label;
      const sample=document.createElement('span'),caption=document.createElement('small');
      caption.textContent=option.label;row.append(sample,caption);
      if(source===systemFont){
        row.dataset.systemFont=option.value;sample.style.fontFamily=option.value;
      }else{row.dataset.fontAsset=option.value;visibleFaces.observe(row);}
      row.onclick=()=>{
        if(row.ariaPressed==='true')return;
        if(source===systemFont)systemFont.value=option.value;
        family.value=source===family?option.value:'';
        family.dispatchEvent(new Event('change',{bubbles:true}));syncSpecimens();
      };
      fonts.append(row);
    }
    syncSpecimens();
  }
  function syncPartial(){
    const selected=text.selectionStart!==text.selectionEnd&&!composing;
    const reveal=selected&&partial.hidden;
    partial.hidden=!selected;
    if(reveal)cue(partial.querySelector('summary'));
    if(!selected)partial.open=false;
  }
  text.addEventListener('select',syncPartial);
  text.addEventListener('selectionchange',syncPartial);
  text.addEventListener('pointerup',syncPartial);
  text.addEventListener('keyup',syncPartial);
  partial.hidden=true;
  let fontRequest=0;
  async function refreshFonts(){
    const request=++fontRequest;
    const assets=await fontAssets();if(request!==fontRequest)return;
    const partialChoice=partialFamily.value;
    partialFamily.replaceChildren(new Option('ゴシック','sans-serif'),new Option('明朝','serif'),new Option('等幅','monospace'),
      ...assets.map(asset=>new Option(asset.name,'asset:'+asset.id)));
    partialFamily.value=[...partialFamily.options].some(option=>option.value===partialChoice)?partialChoice:'sans-serif';
    family.replaceChildren(new Option('端末のフォントを使う',''),...assets.map(asset=>new Option(asset.name,asset.id)));
    if(fontId&&!assets.some(asset=>asset.id===fontId)){
      family.add(new Option('不足しているフォント',fontId));
      status.textContent='元のフォントがこの端末にありません。保存済みの外観を保持しています。編集を適用する前にフォントを選び直してください。';
    }
    family.value=fontId;populateFonts();
    systemFont.disabled=!!fontId;embed.disabled=!fontId&&!styleRanges.some(range=>range.fontAsset);
    const ids=new Set(assets.map(asset=>asset.id));
    const layers=api.context()?.missingFontCandidates.filter(layer=>!ids.has(layer.assetId))??[];
    missing.textContent=layers.length?'不足しているフォントを使うレイヤー '+layers.map(layer=>layer.name).join('、'):'';
  }
  let editedTransform:EditableText['transform'];
  function draft():EditableText{
    return validateEditableArtwork({
      ...(editedTransform?{transform:editedTransform}:{}),
      kind:'text',text:text.value.replace(/\r\n?/g,'\n'),origin:{x:x.valueAsNumber,y:y.valueAsNumber},
      size:size.valueAsNumber,align:align.value,spacing:spacing.valueAsNumber,lineHeight:lineHeight.valueAsNumber,
      vertical:direction.value==='vertical',color:color.value,family:fontId?fontFamily(fontId):systemFont.value,
      ...(combineDigits.checked?{combineDigits:true}:{}),
      ...(fontId?{fontAsset:fontId}:{}),...(embed.checked?{embedFont:true}:{}),
      ...(boxWidth.valueAsNumber>0?{boxWidth:boxWidth.valueAsNumber}:{}),
      ...(boxHeight.valueAsNumber>0?{boxHeight:boxHeight.valueAsNumber}:{}),
      ...(styleRanges.length?{styleRanges}:{} )
    }) as EditableText;
  }
  async function show(content:EditableText|Awaited<ReturnType<typeof outlineText>>,target=preview){
    const context=api.context(),request=++previewRequest;
    if(!context)return;
    const ratio=Math.min(1,280/Math.max(context.width,context.height));
    const width=Math.max(1,Math.round(context.width*ratio)),height=Math.max(1,Math.round(context.height*ratio));
    try{
      const pixels=await runArtwork({content,width:context.width,height:context.height,outputWidth:width,outputHeight:height});
      if(request===previewRequest)paintPreview(target,pixels,width,height);
    }catch(error){if(request===previewRequest){target.hidden=true;throw error;}}
  }
  async function refresh(){
    originalPreview.hidden=true;previewCaption.textContent='';overflowWarning.textContent='';
    if(composing||!text.value.trim()){previewRequest++;preview.hidden=true;return;}
    const request=previewRequest+1;
    try{
      const current=draft();
      await show(current);
      if(request!==previewRequest)return;
      if(current.boxWidth===undefined&&current.boxHeight===undefined)return;
      const context=preview.getContext('2d');
      if(!context)return;
      const family=current.family.replace(/["\\\n\r]/g,'');
      const font=['serif','sans-serif','monospace'].includes(family)?family:'"'+family+'", sans-serif';
      context.font=current.size+'px '+font;
      const layout=current.styleRanges?.length?layoutStyledText(current,(character,fontSize,bold,italic,family)=>{
        context.font=textCanvasFont(family,fontSize,bold,italic);
        return context.measureText(character).width;
      }):layoutEditableText(current,characters=>context.measureText(characters).width+
        Math.max(0,Array.from(characters).length-1)*current.spacing);
      if(layout.overflow)
        overflowWarning.textContent='⚠ 文字枠に入りきらない文章があります。枠を広げるか文字サイズを下げてください。元の文章は保存されています。';
    }catch(error){status.textContent=error instanceof Error?error.message:String(error);}
  }
  // Retain only the latest requested text while a font or preview is
  // being prepared. A reset or an explicit outline preview supersedes it.
  let waiting=0,rendering=false;
  async function paintLatest(){
    if(rendering)return;
    rendering=true;
    try{
      while(waiting&&waiting===previewRequest){
        waiting=0;
        await refresh();
      }
    }finally{rendering=false;}
  }
  // Group rapid keystrokes into one preview per animation frame.
  function schedulePreview(){
    syncPartial();
    waiting=++previewRequest;
    if(previewScheduled)return;
    previewScheduled=true;
    requestAnimationFrame(()=>{
      previewScheduled=false;
      if(!composing)syncSpecimens();
      void paintLatest();
    });
  }
  async function inspectFont(){
    const requested=fontId;
    compatibility.textContent='';
    if(!requested)return;
    const warning=await fontOutlineCapability(requested);
    if(requested===fontId)compatibility.textContent=warning??'このフォントは文字の輪郭化に対応しています。';
  }
  function reset(){
    const context=api.context();
    if(!context)throw Error('作品を開いてください。');
    editing=undefined;editedTransform=undefined;initialized=true;fontId='';embed.checked=false;text.value='';
    styleRanges=[];previousText='';partialMessage.textContent='';
    x.value=String(Math.round(context.width/4));y.value=String(Math.round(context.height/4));
    color.value=context.color;direction.value='horizontal';align.value='left';
    size.value='48';spacing.value='0';lineHeight.value='1.25';boxWidth.value='0';boxHeight.value='0';systemFont.value='sans-serif';
    compatibility.textContent='';previewRequest++;preview.hidden=true;originalPreview.hidden=true;previewCaption.textContent='';
    status.textContent='';syncPartial();syncSpecimens();
  }
  function selectedText(){
    const layer=api.context()?.selected;
    if(layer?.content?.kind!=='text')throw Error('先に文字レイヤーを選んでください。');
    return {id:layer.id,name:layer.name,content:layer.content};
  }
  function write(content:EditableText){
    editedTransform=content.transform;
    text.value=content.text;previousText=content.text;styleRanges=[...(content.styleRanges??[])];
    partialMessage.textContent=styleRanges.length?'部分書式 '+styleRanges.length+'か所を保持しています。':'';
    x.value=String(content.origin.x);y.value=String(content.origin.y);
    size.value=String(content.size);boxWidth.value=String(content.boxWidth??0);boxHeight.value=String(content.boxHeight??0);
    align.value=content.align;spacing.value=String(content.spacing);
    lineHeight.value=String(content.lineHeight);direction.value=content.vertical?'vertical':'horizontal';
    combineDigits.checked=content.combineDigits===true;
    color.value=content.color;fontId=content.fontAsset??'';embed.checked=content.embedFont===true;
    if(!fontId)systemFont.value=content.family;
    syncPartial();syncSpecimens();
  }
  family.onchange=()=>{
    fontId=family.value;systemFont.disabled=!!fontId;embed.disabled=!fontId&&!styleRanges.some(range=>range.fontAsset);embed.checked=false;
    schedulePreview();void inspectFont().catch(error=>{compatibility.textContent=error instanceof Error?error.message:String(error);});
  };
  controls.addEventListener('change',schedulePreview);
  text.addEventListener('compositionstart',()=>{composing=true;syncPartial();previewRequest++;});
  text.addEventListener('compositionend',()=>{composing=false;schedulePreview();});
  text.oninput=()=>{
    const next=text.value.replace(/\r\n?/g,'\n');
    styleRanges=rebaseTextStyles(previousText,next,styleRanges);
    previousText=next;
    schedulePreview();
  };
  function selectedTextRange(){
    const start=text.selectionStart,end=text.selectionEnd;
    if(start===end)throw Error('文章の一部分を選択してから設定してください。');
    return {start,end};
  }
  function updateSelectedText(patch:TextStylePatch,clear=false){
    if(composing)throw Error('変換中の文字を確定してください。');
    const range=selectedTextRange();
    const next=applyTextSelectionStyle(text.value,styleRanges,range.start,range.end,patch,clear);
    if(next.length>text.value.length)throw Error('部分書式が多すぎます。近くの同じ書式をまとめてください。');
    styleRanges=next;changed();
    embed.disabled=!fontId&&!styleRanges.some(range=>range.fontAsset);
    if(embed.disabled)embed.checked=false;
    partialMessage.textContent=clear?'選択部分の個別書式を解除しました。':'選択部分の書式を変更しました。';
    schedulePreview();
    text.focus({preventScroll:true});
    text.setSelectionRange(range.start,range.end);
  }
  partialActions.append(
    button('選択した文字の色を変更',()=>updateSelectedText({color:partialColor.value}),status),
    button('選択した文字のサイズを変更',()=>updateSelectedText({size:partialSize.valueAsNumber}),status),
    button('選択した文字の書体を変更',()=>updateSelectedText(partialFamily.value.startsWith('asset:')?
      {fontAsset:partialFamily.value.slice(6)}:{family:partialFamily.value as NonNullable<TextStyleRange['family']>,fontAsset:null}),status),
    button('選択した文字を太字に',()=>updateSelectedText({bold:true}),status),
    button('選択した文字の太字を解除',()=>updateSelectedText({bold:false}),status),
    button('選択した文字を斜体に',()=>updateSelectedText({italic:true}),status),
    button('選択した文字の斜体を解除',()=>updateSelectedText({italic:false}),status),
    button('選択部分の書式を解除',()=>updateSelectedText({},true),status)
  );
  file.onchange=async()=>{
    const selected=file.files?.[0];file.value='';
    if(!selected)return;
    try{
      const asset=await importFont(selected);
      fontId=asset.id;embed.checked=false;await refreshFonts();changed();schedulePreview();
      status.textContent='フォントをこの端末の素材庫へ読み込みました。';
      await inspectFont();
    }catch(error){status.textContent=error instanceof Error?error.message:String(error);}
  };
  let owner:ReturnType<typeof api.context>,baseline='';
  const fingerprint=()=>{try{return JSON.stringify(draft());}catch{return '';}};
  const remember=()=>{owner=api.context();baseline=fingerprint();};
  const session=editSession(panel,async()=>{
    if(composing)throw Error('変換中の文字を確定してください。');
    if(!text.value.trim())throw Error('文字を入力してください。');
    const now=api.context();
    if(!now||now.drawing!==owner?.drawing||now.selected.id!==(editing??owner.selected.id))
      throw Error('描画先が変わりました。元のレイヤーを選んでください。');
    await api.save(draft(),'文字',editing);
    editing=api.context()?.selected.id;remember();syncTarget();
  },status,()=>discard(),()=>editing?'文字の更新':'文字の追加',()=>{panel.open=true;text.focus();});
  function discard(){
    session.cancel();reset();remember();syncTarget();
  }
  function changed(){
    if(!initialized)return;
    if(!owner)owner=api.context();
    const state=fingerprint();
    if((!editing&&!text.value.trim())||(state&&state===baseline))session.cancel();
    else session.mark();
    syncTarget();
  }
  actions.append(
    button('新しい文字',async()=>{if(session.dirty())return;reset();remember();await refreshFonts();text.focus();},status),
    button('選んだ文字を編集',async()=>{
      if(session.dirty())return;const current=selectedText();editing=current.id;initialized=true;write(current.content);remember();
      status.textContent=current.name+'を編集します。';await refreshFonts();await inspectFont();schedulePreview();
    },status),
    button('キャンバスで配置を指定',()=>{
      const context=api.context();
      if(!context)throw Error('作品を開いてください。');
      status.textContent='文字を置く場所をタップしてください。';
      locate(context.drawing,points=>{
        const point=editedTransform?mapArtworkPoint(points[0]!,inverseArtworkAffine(editedTransform)):points[0]!;
        x.value=String(point.x);y.value=String(point.y);changed();void refresh();
      });
    },status),
    button('フォントを読み込む',()=>file.click(),status),
    toolConfirmation(button('文字を適用',()=>session.finish(),status),'apply'),
    toolConfirmation(button('文字の変更を取り消す',()=>discard(),status),'cancel'),
    button('文字の輪郭をパスへ変換',async()=>{
      const current=selectedText(),outline=await outlineText(current.content);
      await show(current.content,originalPreview);
      await show(outline);
      previewCaption.textContent='上：変換前の文字　下：変換後の輪郭。位置・濃さが変わらないか確認してください。';
      if(await appConfirm('選択中の文字レイヤーを輪郭のパスに置き換えます。文章や書体は編集できなくなりますが、Undoで元の文字に戻せます。変換しますか？')){
        const context=api.context();
        if(context?.selected.id!==current.id)throw Error('文字レイヤーを選び直してください。');
        // Updating the same layer prevents duplicate text/path pixels and keeps the original in Undo history.
        await api.save(outline,current.name,current.id);
        editing=undefined;
        status.textContent='同じレイヤーの文字を輪郭に置き換えました。Undoで元の文字に戻せます。';
      }
    },status),
    button('描画用レイヤーへ変換',async()=>{
      const context=api.context();
      if(!context?.selected.content)throw Error('文字・図形・グラデーションのレイヤーを選んでください。');
      if(!await appConfirm('見た目を保ち、元の文字や図形の編集情報を取り除きます。直後にUndoで戻せます。変換しますか？'))return;
      await api.rasterize(context.selected.id);editing=undefined;status.textContent='描画用レイヤーへ変換しました。';
    },status)
  );
  // Explain the outline prerequisite before an unavailable conversion is attempted.
  const outlineHint=document.createElement('p');
  outlineHint.textContent='文字のパス化は、輪郭を読み取れるフォントを読み込み、文字レイヤーに適用した場合に使えます。端末のフォントでは使えません。「フォントを読み込む」から設定してください。';
  const outlineButton=Array.from(actions.querySelectorAll('button')).find(item=>item.textContent==='文字の輪郭をパスへ変換');
  if(outlineButton)outlineButton.before(outlineHint);
  panel.ontoggle=()=>{
    if(!panel.open)return;
    if(api.context()&&(!initialized||(!session.dirty()&&(owner?.drawing!==api.context()?.drawing||editing&&editing!==api.context()?.selected.id)))){reset();remember();}
    void refreshFonts().catch(error=>{status.textContent=error instanceof Error?error.message:String(error);});
  };
  panel.append(title,controls,compatibility,actions,file,overflowWarning,originalPreview,preview,previewCaption,missing,status);host.append(panel);
  const [create,edit,place,load,apply,cancel]=Array.from(actions.children) as HTMLElement[];
  const more=toolDetails(panel,'文字の詳細',layout!,load!,embed.parentElement!,actions);
  more.body.addEventListener('change',schedulePreview);
  create!.textContent='新規';edit!.textContent='再編集';place!.textContent='配置';
  cancel!.textContent='破棄';
  function syncTarget(){
    const layer=api.context()?.selected;
    edit!.hidden=layer?.content?.kind!=='text';
    edit!.textContent='編集 · '+(layer?.name??'');
    create!.hidden=edit!.hidden&&!editing;
    apply!.hidden=cancel!.hidden=true;
    (edit as HTMLButtonElement).disabled=(create as HTMLButtonElement).disabled=session.dirty();
    edit!.ariaPressed=String(!!editing);create!.ariaPressed=String(!editing);
    apply!.textContent=editing?'更新':'追加';
    (apply as HTMLButtonElement).disabled=!text.value.trim()||!!editing&&layer?.id!==editing;
  }
  for(const el of [edit!,create!])el.addEventListener('click',()=>queueMicrotask(syncTarget));
  panel.addEventListener('toggle',syncTarget);
  panel.addEventListener('studio:edit-layer',()=>{
    syncTarget();
    if(!edit!.hidden)(edit as HTMLButtonElement).click();
  });
  for(const root of [controls,more.body]){
    root.addEventListener('input',changed);root.addEventListener('change',changed);
  }
  document.addEventListener('illustro-draft-change',()=>{if(panel.open)syncTarget();});
  const footer=document.createElement('div');footer.className='text-apply';footer.append(cancel!,apply!);
  panel.append(footer);
  more.bar.prepend(create!,edit!);
  controls.classList.add('text-basic');
  family.parentElement!.hidden=systemFont.parentElement!.hidden=true;
  family.dataset.workspaceNative=systemFont.dataset.workspaceNative='';
  controls.prepend(text.parentElement!,partial,fonts,size.parentElement!,color.parentElement!);
  populateFonts();
  controls.append(place!);
}
