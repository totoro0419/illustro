// Keep preview comparisons local to a dedicated control, without claiming
// any canvas gestures. A second contact cannot release the first.
export function comparisonHold(showOriginal:()=>boolean,restore:()=>void){
  const button=document.createElement('button');button.type='button';button.className='fx-hold';
  button.textContent='押している間だけ元の絵';button.ariaPressed='false';
  let owner:number|string|null=null,watch:AbortController|undefined;
  function reset(){
    watch?.abort();watch=undefined;owner=null;button.ariaPressed='false';
  }
  function release(){
    if(owner===null)return;
    reset();restore();
  }
  function start(key:number|string){
    if(owner!==null||!showOriginal())return;
    owner=key;button.ariaPressed='true';watch=new AbortController();
    const {signal}=watch;
    window.addEventListener('blur',release,{signal});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)release();},{signal});
  }
  button.onpointerdown=e=>{
    if(e.button!==0||owner!==null)return;
    button.setPointerCapture(e.pointerId);start(e.pointerId);
  };
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=(e:PointerEvent)=>{
    if(owner===e.pointerId)release();
  };
  button.oncontextmenu=e=>e.preventDefault();
  button.onkeydown=e=>{
    if(e.key==='Escape'&&owner!==null){e.preventDefault();release();return;}
    if(e.key===' '||e.key==='Enter'){e.preventDefault();if(!e.repeat)start(e.key);}
  };
  button.onkeyup=e=>{if(owner===e.key)release();};
  button.onblur=release;
  return {button,held:()=>owner!==null,reset,release};
}
