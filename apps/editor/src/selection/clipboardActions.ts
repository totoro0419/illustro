import type {ArtworkAccess} from '../artworkAccess';
import {transformSources} from '../transform/sources';
import type {ArtworkClipboard} from './clipboard';
import {installClipboardPanel} from './clipboardPanel';
import type {SelectionWorkbench} from './panel';

interface ClipboardUI {
  ready:()=>boolean;
  canEdit:()=>boolean;
  download:(value:Blob,name:string)=>void;
  status:HTMLElement;
  readonly toolRequest:number;
  transform:()=>void;
}

/** A paste is committed as one edit. Opening transform handles is optional
 * and must not override a tool chosen while the paste was in progress. */
export function installClipboardActions(access:ArtworkAccess,clipboard:ArtworkClipboard,panel:SelectionWorkbench,ui:ClipboardUI){
  async function pasteArtwork(placement:'auto'|'center'|'original'|{x:number;y:number;confirmed?:true},current=false,duplicate=false){
    let transform=false;
    const request=ui.toolRequest,originalMask=panel.active(),work=access.controller;
    await access.run(async drawing=>{
      if(duplicate)await clipboard.copy(access.controller,drawing,{merged:false,selectionOnly:true});
      if(work!==access.controller||duplicate&&originalMask!==panel.active())throw Error('選択範囲が変わったため複製を中止しました。');
      const info=clipboard.summary;
      const {width,height,documentId}=access.controller.document.root;
      if(placement==='auto'&&info){
        const fits=info.originX>=0&&info.originY>=0&&info.originX+info.width<=width&&info.originY+info.height<=height;
        placement=info.sourceDocumentId===documentId||(fits&&info.sourceDocumentId!=='external-image')
          ?{x:info.originX,y:info.originY,confirmed:true}:'center';
      }
      const result=await clipboard.paste(access.controller,placement==='auto'?'center':placement,current?drawing:undefined);
      transformSources(work.document).pasted(result.revision,result.layerId,result.floating,duplicate?originalMask:null);
      transform=!clipboard.summary?.group&&!access.controller.selectedLayer.editable;
      return 'edit';
    });
    if(transform&&work===access.controller&&request===ui.toolRequest&&(!duplicate||originalMask===panel.active()))ui.transform();
  }
  const controls=installClipboardPanel({
    canEdit:ui.canEdit,
    getView:()=>ui.ready()&&access.drawing?{
      drawing:access.drawing,width:access.controller.document.root.width,height:access.controller.document.root.height
    }:null,
    hasSelection:()=>!!access.drawing?.selectedRectangle,
    copy:(merged,selection,embedFonts=false)=>access.run(async drawing=>{
      await clipboard.copy(access.controller,drawing,{merged,selectionOnly:selection,embedFonts});return 'read';
    }),
    copyGroup:(embedFonts=false)=>access.run(async drawing=>{
      await clipboard.copy(access.controller,drawing,{merged:false,selectionOnly:false,group:true,embedFonts});return 'read';
    }),
    cut:()=>access.run(async drawing=>{
      await clipboard.cut(access.controller,drawing);return 'edit';
    }),
    duplicate:()=>pasteArtwork('auto',false,true),
    paste:pasteArtwork,
    exportPng:async()=>ui.download(await clipboard.makePng(),'illustro-copy.png'),
    importFile:async(file:File)=>{
      await clipboard.importImage(file,file.name);
      ui.status.textContent='「'+file.name+'」を貼り付け用に読み込みました。';
    },
    readSystem:async()=>{
      const image=await clipboard.readSystemClipboard();
      ui.status.textContent='端末から '+image.width+'×'+image.height+' の画像を読み込みました。';
    },
    writeSystem:()=>clipboard.writeSystemClipboard()
  },clipboard);
  return {
    refresh:controls.refresh,
    place:async(file:File)=>{
      const work=access.controller;
      await clipboard.importImage(file,file.name);
      if(work!==access.controller)throw Error('作品が切り替わったため中止しました。');
      await pasteArtwork('center');
    }
  };
}
