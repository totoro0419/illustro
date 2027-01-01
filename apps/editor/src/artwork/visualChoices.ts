import './visualChoices.css';

/** Keep the original select as the single value used by drafts, restores and undo. */
export function visualChoices(source:HTMLSelectElement, name:string,
  draw:(value:string,item:HTMLButtonElement)=>void, captions:Readonly<Record<string,string>>={}){
  const row=document.createElement('div');
  row.className='art-choices';row.role='group';row.ariaLabel=name;
  const items=Array.from(source.options,option=>{
    const item=document.createElement('button');
    item.type='button';item.title=item.ariaLabel=option.label;
    item.dataset.artValue=option.value;
    draw(option.value,item);
    const caption=document.createElement('span');caption.textContent=captions[option.value]??option.label;
    item.append(caption);
    item.onclick=()=>{
      if(option.disabled||source.disabled||source.value===option.value)return;
      source.value=option.value;source.dispatchEvent(new Event('change',{bubbles:true}));
    };
    row.append(item);
    return item;
  });
  function sync(){
    for(const item of items)item.ariaPressed=String(item.dataset.artValue===source.value);
  }
  source.parentElement!.before(row);source.parentElement!.hidden=true;
  source.dataset.workspaceNative='';
  source.addEventListener('change',sync);sync();
  return {row,sync,items};
}
