import type {FoundationPreset} from '@illustro/brush-rt';
import {previewQueue} from './brushRows';
import type {LayerThumbnailList} from './layerThumbnailList';
import {icon,type IconName} from './icons';
import './commandSamples.css';

const symbols:Record<string,IconName>={
  undo:'undo',redo:'redo',paint:'brush',erase:'eraser',smartFill:'smartFill',smudge:'smudge',
  transform:'transform',move:'move',eyedropper:'eyedropper',addLayer:'plus',layer:'layers',
  save:'save',saveCopy:'copy',open:'open',new:'plus',recover:'recover',exportImage:'export',
  selection:'selection',selectionClear:'close',c06CopySelection:'copy',c06CutSelection:'cut',
  c06Paste:'paste',flipH:'flipH',flipV:'flipV',resetRotation:'rotate',zoomIn:'zoom',zoomOut:'zoom',
  layerClipping:'clip',layerSoloToggle:'eye',layerAlphaLock:'alphaLock',guideEnabled:'ruler',
  layerBlendMode:'smudge',colorPage:'color',brushPage:'presets',home:'home','workspace:brush':'presets',
  'workspace:color':'color','workspace:history':'history','workspace:assets':'assets',
  'workspace:automation':'automation','workspace:reference':'reference','workspace:navigator':'zoom'
};
const groups:Record<string,IconName>={
  '描画':'brush','色':'color','編集':'editStroke','設定':'settings','レイヤー':'layers',
  '表示':'eye','保存':'save','作品':'document','履歴':'history','効果':'effects'
};

export function commandSamples(results:HTMLElement,brush:(id:string)=>FoundationPreset|undefined,layers:LayerThumbnailList){
  const previews=previewQueue(results);
  const refreshLayers=layers.attachList(results);
  function sample(id:string,category:string){
    const box=document.createElement('span');
    box.className='cmd-sample';box.ariaHidden='true';
    if(id.startsWith('color:')){
      const chip=document.createElement('i');chip.style.backgroundColor=id.slice(6);box.append(chip);
    }else if(id.startsWith('layer:')){
      const canvas=document.createElement('canvas');canvas.width=canvas.height=96;
      canvas.dataset.thumbnailLayer=id.slice(6);
      box.append(canvas);
    }else if(id.startsWith('brush:')){
      const preset=brush(id.slice(6));
      if(!preset){box.innerHTML=icon('brush');return box;}
      const canvas=document.createElement('canvas');canvas.width=116;canvas.height=36;
      box.dataset.previewPending='';box.append(canvas);previews.watch(canvas,preset);
    }else box.innerHTML=icon(symbols[id]??groups[category]??'all');
    return box;
  }
  return {sample,reset:previews.clear,refreshLayers};
}
