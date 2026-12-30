import {removeAfterExit} from './surfaceMotion';
import type {CoreDocument} from '@illustro/core';
import type {ExternalFileConflict,PersistenceCoordinator} from '../persistence/coordinator';
import {fingerprintRenderedPixels,sameRenderedPixels,type VisualFingerprint} from '../persistence/visualIntegrity';
import {captureExport,exportImage,renderFrozenArtwork,encodePng,type FrozenExport} from '../export/basicExport';
import {createHistoryComparison} from './artworkHistoryView';
import {uiLocale} from './language';

type SaveCopy=(artwork:CoreDocument)=>void;

// Both dialogs own transient preview images. Release each URL even if the
// second comparison fails or the user closes before the second render.
function comparisonImages(dialog:HTMLDialogElement,previews:HTMLElement){
  const urls:string[]=[],views:Array<()=>void>=[];
  previews.className='artwork-history-previews';
  dialog.addEventListener('close',()=>{
    for(const dispose of views)dispose();
    for(const url of urls)URL.revokeObjectURL(url);
    removeAfterExit(dialog);
  },{once:true});
  return (label:string,image:{blob:Blob;width:number;height:number})=>{
    if(!dialog.open)return;
    const url=URL.createObjectURL(image.blob);urls.push(url);
    const view=createHistoryComparison(url,label,image.width,image.height);
    previews.append(view.figure);views.push(view.dispose);
  };
}

export function showMigrationDetails(source:()=>Promise<FrozenExport>,converted:CoreDocument,notices:readonly string[],saveCopy:SaveCopy){
  const dialog=document.createElement('dialog'),section=document.createElement('section');
  const title=document.createElement('h2'),message=document.createElement('p'),status=document.createElement('output');
  title.textContent='旧形式から移行した作品';
  message.textContent='元ファイルは変更されていません。移行コピーを新しい作品ファイルとして保存できます。';
  const details=document.createElement('ul');
  for(const notice of notices){const item=document.createElement('li');item.textContent=notice;details.append(item);}
  const compare=document.createElement('button'),save=document.createElement('button'),close=document.createElement('button');
  compare.type=save.type=close.type='button';
  compare.textContent='移行前後の絵を見比べる';
  save.textContent='新形式で別名保存';
  close.textContent='閉じる';
  const previews=document.createElement('div');
  const present=comparisonImages(dialog,previews);
  status.setAttribute('aria-live','polite');
  close.onclick=()=>dialog.close();
  save.onclick=()=>{dialog.close();saveCopy(converted);};
  compare.onclick=async()=>{
    compare.disabled=true;
    status.textContent='移行前後の色・透明度を含む全画素を比較しています。';
    try{
      const fingerprints:VisualFingerprint[]=[];
      for(const [capture,label] of [[source,'移行前'],[async()=>captureExport(converted),'移行コピー']] as const){
        if(!dialog.open)return;
        const frozen=await capture();
        if(!dialog.open)return;
        // Render only once for both the visual preview and exact pixel checksum.
        // Keep the first full-size buffer out of scope before replaying the next.
        const output=await (async()=>{
          const pixels=await renderFrozenArtwork(frozen);
          const fingerprint=await fingerprintRenderedPixels(pixels,frozen.width,frozen.height);
          const blob=await encodePng(pixels,frozen.width,frozen.height);
          return {blob,fingerprint,width:frozen.width,height:frozen.height};
        })();
        if(!dialog.open)return;
        fingerprints.push(output.fingerprint);
        present(label,output);
      }
      status.textContent=fingerprints.length===2&&sameRenderedPixels(fingerprints[0]!,fingerprints[1]!)
        ?'描き出した画像の全画素（色・透明度）が一致しました。元ファイルと移行コピーの比較結果です。'
        :'移行前後の画像データに差があります。両方の絵を見比べ、元ファイルは残してください。';
    }catch(error){
      if(dialog.open)status.textContent='比較を完了できませんでした。'+(error instanceof Error?error.message:'');
    }
  };
  section.append(title,message,details,compare,save,close,status,previews);
  dialog.className='export-dialog artwork-history-dialog';
  dialog.setAttribute('aria-label','旧形式の移行結果');
  dialog.append(section);document.body.append(dialog);

  dialog.showModal();
}
export function showExternalSaveConflict(error:ExternalFileConflict,local:CoreDocument,persistence:Pick<PersistenceCoordinator,'decodePortable'>,saveCopy:SaveCopy){
  const dialog=document.createElement('dialog'),section=document.createElement('section'),title=document.createElement('h2');
  const details=document.createElement('p'),status=document.createElement('output'),previews=document.createElement('div');
  title.textContent='保存先に別の版があります';
  details.textContent=error.changedFile.name+' · '+new Date(error.changedFile.lastModified).toLocaleString(uiLocale());
  status.setAttribute('aria-live','polite');
  const present=comparisonImages(dialog,previews);
  dialog.className='export-dialog artwork-history-dialog';dialog.setAttribute('aria-label',title.textContent);
  const save=document.createElement('button'),compare=document.createElement('button'),close=document.createElement('button');
  save.type=compare.type=close.type='button';
  save.textContent='別名で保存';compare.textContent='版を見比べる';close.textContent='閉じる';
  close.onclick=()=>dialog.close();
  save.onclick=()=>{dialog.close();saveCopy(local);};
  compare.onclick=async()=>{
    compare.disabled=true;status.textContent='比較画像を準備しています。';
    try{
      const external=await persistence.decodePortable(new Uint8Array(await error.changedFile.arrayBuffer()));
      for(const [artwork,label] of [[local,'作業中の作品'],[external.document,'保存先の作品']] as const){
        if(!dialog.open)return;
        const result=await exportImage(captureExport(artwork),'png');
        if(!dialog.open)return;
        present(label,result);
      }
      status.textContent='';
    }catch(cause){
      if(dialog.open)status.textContent='比較できませんでした。'+(cause instanceof Error?cause.message:'');
    }
  };
  section.append(title,details,save,compare,close,status,previews);
  dialog.append(section);document.body.append(dialog);

  dialog.showModal();
}
