// The size slider is logarithmic. Its position (0..1000) is never a pixel
// count. Use the engine's numeric field for BOTH capture and restoration.
export function bindDrawingRecall(range:HTMLInputElement,number:HTMLInputElement,caption:HTMLLabelElement){
  const back=document.createElement('button');
  back.type='button';
  back.className='drawing-recall';
  back.hidden=true;
  caption.after(back);
  let start='',previous='';
  const begin=()=>{start=number.value;};
  const refresh=()=>{
    const suffix=range.dataset.unit??'';
    const field=caption.textContent??'';
    const valid=!!previous&&previous!==number.value&&+previous>=+number.min&&+previous<=+number.max;
    back.hidden=!valid;
    if(!valid){delete number.dataset.rangeStart;return;}
    number.dataset.rangeStart=previous;
    back.ariaLabel=back.title=field+'を直前の'+previous+suffix+'に戻す';
    back.textContent='↶ '+previous+suffix;
  };
  const finish=()=>{
    if(start&&number.value&&start!==number.value)previous=start;
    start='';
    refresh();
  };
  const apply=(value:string)=>{
    if(!value||number.disabled||range.disabled||+value<+number.min||+value>+number.max)return;
    number.value=value;
    number.dispatchEvent(new Event('change',{bubbles:true}));
  };
  for(const input of [range,number]){
    input.addEventListener('pointerdown',begin,true);
    input.addEventListener('keydown',begin,true);
    input.addEventListener('change',finish);
  }
  number.addEventListener('focus',begin);
  range.addEventListener('pointercancel',()=>{
    const original=start;start='';apply(original);
  });
  back.onclick=()=>{begin();apply(previous);};
  range.addEventListener('studio-reset-values',()=>{start=previous='';refresh();});
}
