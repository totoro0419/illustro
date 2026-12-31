import {motion,playMotion,motionAllowed} from './motion';
import {CanvasView,type SavedCanvasView,type ViewState} from '../canvasView';
import type {WorkEntry} from '../persistence/workLibrary';
import './workTransition.css';

type Box=Pick<DOMRect,'left'|'top'|'width'|'height'>;
type Destination={id:string;revision:string;view:ViewState;presented:boolean};
export type WorkTravelHost={
  current:()=>Destination|null;
  readView:(id:string)=>SavedCanvasView|null;
};
type Source={button:HTMLButtonElement;work:WorkEntry;url:string|undefined};
type Trip={id:string;revision:string;screen:string;scroll:number;paper:Box|null;viewportWidth:number;viewportHeight:number};

// Match object-fit:contain. Letterboxing is outside the moving artwork.
export function containedArtwork(frame:Box,width:number,height:number){
  const ratio=Math.min(frame.width/width,frame.height/height);
  const w=width*ratio,h=height*ratio;
  return {left:frame.left+(frame.width-w)/2,top:frame.top+(frame.height-h)/2,width:w,height:h};
}
export function visiblePaper(area:Box,view:ViewState):Box|null{
  if(view.rotation||view.flipX||view.flipY||view.seamless||view.reference||
    Math.abs(area.width-view.cssWidth)>1||Math.abs(area.height-view.cssHeight)>1)return null;
  const width=view.documentWidth*view.zoom,height=view.documentHeight*view.zoom;
  const x=(area.width-width)/2+view.panX,y=(area.height-height)/2+view.panY;
  if(x<-.5||y<-.5||x+width>area.width+.5||y+height>area.height+.5)return null;
  return {width,height,left:x+area.left,top:y+area.top};
}
function samePaper(a:Box,b:Box){
  return Math.max(Math.abs(a.width-b.width),Math.abs(a.height-b.height),
    Math.abs(a.left-b.left),Math.abs(a.top-b.top))<1;
}

export function workTransition(root:HTMLElement,area:HTMLElement,host:WorkTravelHost,
  locate:(id:string)=>Source|null){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const canAnimate=()=>motionAllowed()&&
    typeof HTMLElement.prototype.animate==='function';
  let trip:Trip|undefined,stop:(()=>void)|undefined;

  function preview(source:Source,allowClipping=false){
    const {button,url,work}=source;
    const image=button.querySelector('img');
    if(!url||!image||!image.complete||!image.naturalWidth||image.currentSrc!==url||
      work.thumbnailRevision!==work.revisionId)return;
    const box=containedArtwork(image.getBoundingClientRect(),image.naturalWidth,image.naturalHeight);
    const clipped=box.width<1||box.height<1||box.top<0||box.left<0||
      box.left+box.width>innerWidth||box.top+box.height>innerHeight;
    if(clipped&&!allowClipping)return;
    return {image,box,clipped};
  }
  function animate(image:HTMLImageElement,thumb:Box,paper:Box,back:boolean){
    const move=canAnimate()&&paper.width>thumb.width&&paper.height>thumb.height;
    if(back&&!move)return;
    // The same decoded thumbnail is the only extra resource. It never accepts
    // input or controls the lifetime of preparation, loading or the editor.
    const ghost=document.createElement('img');
    ghost.src=image.currentSrc;ghost.alt='';ghost.ariaHidden='true';
    ghost.className=move?'ih-artwork-flight':'ih-artwork-still';
    ghost.dataset.direction=back?'back':'open';
    ghost.style.width=thumb.width+'px';ghost.style.height=thumb.height+'px';
    const transform=(box:Box)=>'translate('+box.left+'px,'+box.top+'px) scale('+box.width/thumb.width+')';
    const small={transform:transform(thumb),opacity:1},large={transform:transform(paper),opacity:1};
    // Leave the decoded image at the exact paper position until the
    // verified first frame arrives. Reduced motion skips only the travel.
    if(!back)ghost.style.transform=large.transform;
    document.body.append(ghost);
    if(back)image.classList.add('ih-arriving');
    const abort=new AbortController();
    const options={signal:abort.signal,capture:true,passive:true};
    let animation:Animation|undefined;
    const clear=()=>{
      if(stop!==clear)return;
      stop=undefined;abort.abort();
      animation?.cancel();ghost.remove();image.classList.remove('ih-arriving');
    };
    stop=clear;
    for(const event of ['resize','pointerdown','keydown','pagehide','wheel','touchstart'])window.addEventListener(event,clear,options);
    if(back)root.addEventListener('scroll',()=>{if(!samePaper(thumb,containedArtwork(image.getBoundingClientRect(),image.naturalWidth,image.naturalHeight)))clear();},options);
    reduced.addEventListener('change',clear,options);
    if(!move)return;
    try{
      animation=playMotion(ghost,'artwork',back?[large,small]:[small,large],
        {duration:back?motion.enter:motion.travel,easing:motion.settle});
      if(animation){
        animation.oncancel=clear;
        if(back)animation.onfinish=clear;
      }else if(back)clear();
    }catch{clear();}
  }
  // Cropped, rotated and reflected views do not have an unobstructed
  // destination for the travel animation. Clip the still to the viewport.
  function hold(image:HTMLImageElement,bounds:Box,view:ViewState){
    if(view.reference||view.seamless)return;
    const frame=document.createElement('div'),picture=new Image();
    frame.className='ih-artwork-crop';frame.ariaHidden='true';
    Object.assign(frame.style,{left:bounds.left+'px',top:bounds.top+'px',
      width:bounds.width+'px',height:bounds.height+'px'});
    picture.src=image.currentSrc;picture.alt='';
    const sx=view.zoom*(view.flipX?-1:1),sy=view.zoom*(view.flipY?-1:1);
    Object.assign(picture.style,{left:bounds.width/2+view.panX+'px',top:bounds.height/2+view.panY+'px',
      width:view.documentWidth+'px',height:view.documentHeight+'px',
      transform:'translate(-50%,-50%) rotate('+view.rotation+'rad) scale('+sx+','+sy+')'});
    frame.append(picture);document.body.append(frame);
    const abort=new AbortController();
    const clear=()=>{
      if(stop!==clear)return;
      stop=undefined;abort.abort();frame.remove();
    };
    stop=clear;
    for(const event of ['resize','pagehide'])window.addEventListener(event,clear,{signal:abort.signal});
  }
  function reset(){stop?.();trip=undefined;}
  function begin(id:string,screen:string,sameWork=false){
    reset();
    const source=locate(id);
    if(!source)return;
    const {work}=source;
    trip={id,revision:work.revisionId,screen,scroll:root.scrollTop,paper:null,viewportWidth:innerWidth,viewportHeight:innerHeight};
    const visible=preview(source,true);
    if(!visible)return;
    const bounds=area.getBoundingClientRect();
    if(!bounds.width||!bounds.height)return;
    // Use the same mapping and saved zoom as BrushSurface.initialize.
    const model=new CanvasView(work.width,work.height,document.body.classList.contains('canvas-viewport')?.94:1);
    model.resize(bounds.width,bounds.height);
    const saved=sameWork?host.current()?.view:host.readView(id);
    if(saved)model.restore(saved);
    trip.paper=visiblePaper(bounds,model.state);
    // The already active document is editable immediately.
    if(sameWork)return;
    if(trip.paper&&!visible.clipped)animate(visible.image,visible.box,trip.paper,false);
    else hold(visible.image,bounds,model.state);
  }
  function verify(id:string,revision:string,fallback:boolean){
    if(fallback||trip?.id!==id||trip.revision!==revision)reset();
  }
  function arrive(){
    if(!trip)return;
    const current=host.current();
    if(!current||current.id!==trip.id||current.revision!==trip.revision){reset();return;}
    if(!trip.paper){stop?.();return;}
    const actual=visiblePaper(area.getBoundingClientRect(),current.view);
    if(!actual||!samePaper(trip.paper,actual)){trip.paper=null;stop?.();return;}
    if(current.presented){stop?.();return;}
    const opening=stop,deadline=performance.now()+1500;
    function check(){
      if(!opening||opening!==stop)return;
      if(host.current()?.presented||performance.now()>deadline)opening();else requestAnimationFrame(check);
    }
    if(opening)requestAnimationFrame(check);
  }
  function returning(screen:string){
    const from=trip;reset();
    if(!from||screen!==from.screen)return;
    const current=host.current();
    if(!current||from.id!==current.id)return;
    const page=current.presented&&from.paper&&from.revision===current.revision&&
      innerWidth===from.viewportWidth&&innerHeight===from.viewportHeight
        ?visiblePaper(area.getBoundingClientRect(),current.view):null;
    return ()=>{
      if(screen==='home')root.scrollTop=from.scroll;
      const source=locate(from.id);
      if(!source)return;
      source.button.focus({preventScroll:true});
      if(!page||!from.paper||!samePaper(page,from.paper)||source.work.revisionId!==from.revision)return;
      const visible=preview(source);
      if(visible)animate(visible.image,visible.box,page,true);
    };
  }
  return {begin,verify,arrive,returning,reset};
}
