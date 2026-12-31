import {cancelMotion,glideMark,motion,motionAllowed,playMotion} from '../ui/motion';

// The thumbnail and value stay attached to the real scope buttons. Animate
// only the current mark, including a two-row layout on a phone.
export function installExportMotion(dialog:HTMLDialogElement,row:HTMLElement){
  const mark=document.createElement('div');
  mark.className='export-scope-mark';mark.ariaHidden='true';
  let flight:Animation|undefined;
  function reset(){
    flight=undefined;
    cancelMotion(mark,'underline');mark.remove();
    row.removeAttribute('data-travel');
    window.removeEventListener('resize',reset);
  }
  dialog.addEventListener('close',reset);
  const format=dialog.querySelector('#exportFormat'),mode=dialog.querySelector('#exportLosslessWebp');
  const caption=dialog.querySelector('#exportTransparencyInfo')!;
  const dimensions=dialog.querySelector('#exportDetails summary span')!;
  dialog.addEventListener('change',event=>{
    if(!dialog.open||!motionAllowed())return;
    if(event.target===format||event.target===mode){
      playMotion(caption,'format-caption',[
        {opacity:.35,translate:'0 4px'},{opacity:1,translate:'none'}
      ],{duration:motion.shift,easing:motion.settle});
    }
    if(event.target===dialog.querySelector('#exportPixelScale')){
      playMotion(dimensions,'dimensions',[
        {scale:'.9',opacity:.56,transformOrigin:'right center'},
        {scale:'1',opacity:1,transformOrigin:'right center'}
      ],{duration:motion.enter,easing:motion.spring});
    }
  });
  return (previous:Element|null,next:Element|null)=>{
    if(!previous||!next||previous===next||!dialog.open||!motionAllowed())return;
    const a=(flight?mark:previous).getBoundingClientRect(),b=next.getBoundingClientRect(),box=row.getBoundingClientRect();
    reset();
    if(!a.width||!b.width||!box.width||!box.height)return;
    const sx=row.offsetWidth/box.width,sy=row.offsetHeight/box.height;
    const dx=(a.left-b.left)*sx,dy=(a.bottom-b.bottom)*sy;
    mark.style.left=(b.left-box.left)*sx+'px';
    mark.style.top=(b.bottom-box.top)*sy-2+'px';
    mark.style.width=b.width*sx+'px';
    row.dataset.travel='';row.append(mark);
    const animation=Math.abs(dy)<1?glideMark(mark,dx,a.width*sx,b.width*sx):
      playMotion(mark,'underline',[
        {transform:'translate('+dx+'px,'+dy+'px) scaleX('+a.width/b.width+')'},
        {transform:'translate('+dx*.5+'px,'+dy*.5+'px) scaleX(.35)',opacity:.38,offset:.5},
        {transform:'none'}
      ],{duration:motion.travel,easing:motion.settle});
    if(!animation){reset();return;}
    flight=animation;
    const finish=()=>{if(flight===animation)reset();};
    animation.finished.then(finish,finish);
    window.addEventListener('resize',reset);
    if(next.firstElementChild)playMotion(next.firstElementChild,'scope-thumbnail',[
      {scale:'.82',opacity:.56},{scale:'1',opacity:1}
    ],{duration:motion.enter,easing:motion.spring});
  };
}
