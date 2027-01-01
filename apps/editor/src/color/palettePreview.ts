import {hex,type ForegroundColor} from './model';
import {icon} from '../ui/icons';
import './palettePreview.css';

export function currentSwatch(state:ForegroundColor,feedback:HTMLElement){
  const button=document.createElement('button');button.type='button';button.className='save-current-color';
  let signature='';
  function sync(){
    if(state.isEditing)return;
    const key=state.paletteVersion+' '+hex(state.current);
    if(key===signature)return;
    signature=key;
    const saved=state.palette.swatches.some(({color})=>hex(color)===hex(state.current));
    button.ariaLabel=button.title=state.palette.name+(saved?'に登録済み':'にこの色を追加');
    button.disabled=saved;
    button.innerHTML=icon(saved?'check':'plus');
  }
  button.onclick=()=>{
    try{
      if(!state.isEditing&&state.addSwatch())feedback.textContent=state.palette.name+'に追加しました。';
    }catch(error){feedback.textContent=error instanceof Error?error.message:String(error);}
  };
  sync();
  return {button,sync};
}

export function palettePreview(state:ForegroundColor,selector:HTMLSelectElement){
  const strip=document.createElement('div');strip.className='palette-preview';
  strip.role='group';strip.ariaLabel='パレットの見本';
  selector.dataset.workspaceNative='';selector.hidden=true;
  const label=selector.closest('label')!;
  label.after(strip);label.hidden=true;
  let previousId:string|undefined;
  function revealSelection(){
    const current=strip.querySelector<HTMLElement>('[aria-pressed=true]');
    if(!current||!strip.clientHeight)return;
    const row=current.getBoundingClientRect(),area=strip.getBoundingClientRect();
    if(row.top<area.top)strip.scrollTop+=row.top-area.top;
    else if(row.bottom>area.bottom)strip.scrollTop+=row.bottom-area.bottom;
  }
  new ResizeObserver(revealSelection).observe(strip);
  return ()=>{
    const top=strip.scrollTop;
    const palettes=state.availablePalettes;
    const focus=document.activeElement instanceof HTMLElement&&strip.contains(document.activeElement)?document.activeElement.dataset.paletteName:undefined;
    strip.replaceChildren(...palettes.map(palette=>{
      const row=document.createElement('div'),name=document.createElement('button');
      name.type='button';name.textContent=name.title=(palette.folder?palette.folder+' / ':'')+palette.name;
      name.dataset.paletteName=palette.id;name.ariaPressed=String(palette.id===state.paletteId);
      name.onclick=()=>state.selectPalette(palette.id);
      row.append(name);
      const n=Math.min(4,palette.swatches.length);
      for(let j=0;j<n;j++){
        const {color}=palette.swatches[Math.round(j*(palette.swatches.length-1)/Math.max(1,n-1))]!;
        const swatch=document.createElement('button');swatch.type='button';
        swatch.title=swatch.ariaLabel=palette.name+' '+hex(color);swatch.style.setProperty('--ink',hex(color));
        swatch.dataset.paletteName=palette.id;
        swatch.onclick=()=>{state.selectPalette(palette.id);state.choose(color);};
        row.append(swatch);
      }
      return row;
    }));
    strip.scrollTop=top;
    if(state.paletteId!==previousId)revealSelection();
    previousId=state.paletteId;
    const current=strip.querySelector<HTMLButtonElement>('[aria-pressed=true]');
    if(current&&focus===state.paletteId)current.focus({preventScroll:true});
  };
}
