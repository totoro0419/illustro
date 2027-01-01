import type {ArtworkGuide} from '@illustro/core';
import type {CanvasView,Point} from '../canvasView';
import type {LockedGuide} from '../strokeGuide';
import {axes,dragRuler,family,handles} from './rulerGeometry';

type RulerHost={
  view:()=>CanvasView|null;
  viewport:()=>HTMLElement;
  dimensions:()=>{width:number;height:number};
  drawing:()=>boolean;
  ellipse:()=>LockedGuide['ellipse'];
  blocked:()=>boolean;
  commit:(next:ArtworkGuide)=>void;
  cancelled:()=>void;
};

/** Owns the handle capture and its SVG preview. Only commit mutates a saved ruler.
 * The stroke captures the ruler at pen-down and can change its active axis. */
export class CanvasRuler{
  private disposed=false;
  private dragFrame=0;
  private stopFrame(){
    if(this.dragFrame)cancelAnimationFrame(this.dragFrame);
    this.dragFrame=0;
  }
  constructor(private host:RulerHost){}
  get guides(){return this.artworkGuides;}
  get dragging(){return this.rulerDrag!==null;}
  owns(id:number){return this.rulerDrag?.id===id;}

  private location(e:PointerEvent){
    const rect=this.host.viewport().getBoundingClientRect();
    return {x:e.clientX-rect.left,y:e.clientY-rect.top};
  }
  private rulerDrag:{viewport:HTMLElement;id:number;index:number;update:ReturnType<typeof dragRuler>;snapped:boolean}|null=null;
  private rulerStop(g:ArtworkGuide){
    const view=this.host.view()!;
    const origin=view.screen(g.origin),{width,height}=this.host.viewport().getBoundingClientRect();
    const points=handles(g,view.zoom).map(p=>view.screen(p));
    return [[1,-1],[-1,-1],[1,1],[-1,1]].map(([dx,dy])=>({x:origin.x+dx!*36,y:origin.y+dy!*36}))
      .find(q=>q.x>20&&q.y>20&&q.x<width-20&&q.y<height-20&&points.every(p=>Math.hypot(p.x-q.x,p.y-q.y)>42));
  }
  begin(e:PointerEvent,available:boolean){
    if(this.disposed)return false;
    const g=this.artworkGuides[0],v=this.host.view();
    // A new press with the same pointer cannot belong to the previous drag.
    if(this.rulerDrag?.id===e.pointerId)this.cancel();
    if(this.rulerDrag)return true;
    if(!v||!g||e.button!==0||!available||!this.showArtworkGuides)return false;
    const p=this.location(e);
    let index=-1,distance=e.pointerType==='touch'?23:16;
    handles(g,v.zoom).forEach((h,i)=>{
      const q=v.screen(h),d=Math.hypot(p.x-q.x,p.y-q.y);
      if(d<distance){distance=d;index=i;}
    });
    if(index<0){
      const stop=this.rulerStop(g);
      if(!stop||Math.hypot(p.x-stop.x,p.y-stop.y)>(e.pointerType==='touch'?21:15))return false;
      e.preventDefault();if(!this.host.blocked())this.host.commit({...g,enabled:false});
      return true;
    }
    e.preventDefault();
    if(this.host.blocked())return true;
    const update=dragRuler(g,index,v.document(p),v.zoom);
    const viewport=this.host.viewport();
    try{
      viewport.setPointerCapture(e.pointerId);
      if(!viewport.hasPointerCapture(e.pointerId))return true;
    }catch(error){
      // The OS may already have cancelled the contact.
      if(error instanceof DOMException&&error.name==='NotFoundError')return true;
      throw error;
    }
    this.rulerDrag={viewport,id:e.pointerId,index,update,snapped:false};
    return true;
  }
  private release(){
    const drag=this.rulerDrag;
    if(!drag)return false;
    this.rulerDrag=null;
    if(drag.viewport.hasPointerCapture(drag.id))drag.viewport.releasePointerCapture(drag.id);
    return true;
  }
  cancel=()=>{
    if(!this.release())return;
    this.previewArtworkGuides(null);
    this.host.cancelled();
  };
  move(e:PointerEvent,finish=false){
    const drag=this.rulerDrag;
    if(!drag||drag.id!==e.pointerId)return false;
    e.preventDefault();
    const view=this.host.view();
    if(!view||(!finish&&!e.buttons)){
      this.cancel();
      return true;
    }
    try{
      const {next,snapped}=drag.update(view.document(this.location(e)));
      drag.snapped=snapped;
      // Keep every sample for magnetic hysteresis. Repaint just the latest
      // pose per frame, and always commit the exact pointer-up position.
      if(finish){this.stopFrame();this.rulerDrag=null;this.host.commit(next);}
      else{
        this.guidePreview=[next];
        if(!this.dragFrame)this.dragFrame=requestAnimationFrame(()=>{
          this.dragFrame=0;
          if(this.rulerDrag===drag)this.paintArtworkGuides();
        });
      }
    }catch(error){
      this.cancel();
      throw error;
    }
    return true;
  }
  private paintRulerControls(svg:SVGSVGElement,g:ArtworkGuide,stop:Point|undefined){
    const v=this.host.view()!;
    const ns='http://www.w3.org/2000/svg';
    const group=svg.querySelector('g[data-ruler-handles]')??document.createElementNS(ns,'g');
    group.setAttribute('data-ruler-handles','true');
    group.replaceChildren();
    if(!group.parentNode)svg.append(group);
    group.setAttribute('display',!this.host.drawing()?'inline':'none');
    if(stop){
      const mark=document.createElementNS(ns,'path');
      mark.setAttribute('transform','translate('+stop.x+' '+stop.y+')');
      mark.setAttribute('d','M-13 -10H13V10H-13Z M-8 -10V-5 M-3 -10V-7 M2 -10V-5 M7 -10V-7 M-3 -2V6 M3 -2V6');
      mark.setAttribute('fill','#fff');mark.setAttribute('stroke','#157ba7');mark.setAttribute('stroke-width','2');
      mark.setAttribute('aria-label','定規を休止');group.append(mark);
    }
    handles(g,v.zoom).forEach((p,i)=>{
      const {x,y}=v.screen(p),selected=this.rulerDrag?.index===i;
      const grid=family(g.kind)==='grid',spread=grid&&i===2;
      const resize=family(g.kind)==='ellipse'&&(i===1||i===2);
      const move=i===0||g.kind.startsWith('perspective');
      const dot=document.createElementNS(ns,'circle'),icon=document.createElementNS(ns,'path');
      if(grid&&i>0){
        dot.dataset.rulerAction=spread?'spread':'rotate';
        const title=document.createElementNS(ns,'title');
        title.textContent=spread?'軸の開きを変更':'格子全体を回転';dot.append(title);
      }
      const snapped=selected&&this.rulerDrag?.snapped;
      const rim=grid?(snapped?'#075fb5':'#359ace'):(snapped?'#ffb239':g.color??'#359ace');
      const weight=selected?'3':'1.8';
      if(spread){
        const diamond=document.createElementNS(ns,'rect');
        const r=selected?10:9;
        diamond.setAttribute('x',String(x-r));diamond.setAttribute('y',String(y-r));
        diamond.setAttribute('width',String(2*r));diamond.setAttribute('height',String(2*r));
        diamond.setAttribute('rx','3');diamond.setAttribute('fill','#fff');
        diamond.setAttribute('stroke',rim);
        diamond.setAttribute('stroke-width',weight);
        diamond.setAttribute('transform','rotate(45 '+x+' '+y+')');group.append(diamond);
        dot.setAttribute('opacity','0');
      }
      dot.setAttribute('cx',String(x));dot.setAttribute('cy',String(y));
      dot.setAttribute('r',selected?'12':'10');
      dot.setAttribute('stroke',rim);
      dot.setAttribute('stroke-width',weight);dot.setAttribute('fill','#fff');
      icon.setAttribute('transform','translate('+x+' '+y+')'+(resize?' rotate('+(g.angle+(i===2?90:0)+Math.atan2(v.screen({x:p.x+1,y:p.y}).y-y,v.screen({x:p.x+1,y:p.y}).x-x)*180/Math.PI)+')':''));
      icon.setAttribute('d',move?'M-6 0H6M0 -6V6M-4 -2L-6 0L-4 2M4 -2L6 0L4 2M-2 -4L0 -6L2 -4M-2 4L0 6L2 4':
        spread?'M-5 4L3 -5M-5 4H6M1 4A6 6 0 0 0 -1 0':
        grid?'M5 -1A5 5 0 1 0 4 3M5 -6V-1H0M-1 -1H1V1H-1Z':
        resize?'M-6 0H6M-3 -3L-6 0L-3 3M3 -3L6 0L3 3':'M5 0A5 5 0 1 0 3 4M5 -5V0H0');
      icon.setAttribute('stroke',grid?'#096aaf':'#16384b');icon.setAttribute('stroke-width','1.5');icon.setAttribute('fill','none');
      group.append(dot,icon);
    });
  }
  private rulerSource:readonly ArtworkGuide[]=[];
  private artworkGuides:readonly ArtworkGuide[]=[];
  private guidePreview:readonly ArtworkGuide[]|null=null;
  private artworkGuideOverlay:SVGSVGElement|null=null;
  private showArtworkGuides=true;
  setArtworkGuides(guides:readonly ArtworkGuide[]){
    if(this.rulerSource===guides)return;
    this.rulerSource=guides;
    const active=guides.findLast(g=>g.enabled);this.artworkGuides=active?[active]:[];this.paintArtworkGuides();
  }
  previewArtworkGuides(guides:readonly ArtworkGuide[]|null){this.guidePreview=guides;this.paintArtworkGuides();}
  showArtworkGuideLines(visible:boolean){this.showArtworkGuides=visible;this.paintArtworkGuides();}
  private guideGeometry:Readonly<{items:readonly ArtworkGuide[];width:number;height:number;preview:boolean}>|null=null;
  private paintArtworkGuides(){
    this.stopFrame();
    if(this.disposed)return;
    const view=this.host.view(),root=this.host.dimensions(),items=this.guidePreview??this.artworkGuides;
    if(!view||!items.length||!this.showArtworkGuides){
      this.artworkGuideOverlay?.remove();this.artworkGuideOverlay=null;this.guideGeometry=null;return;
    }
    // Read viewport geometry before writing the SVG to avoid flushing it.
    const stop=this.rulerStop(items[0]!);
    const ns='http://www.w3.org/2000/svg';
    if(!this.artworkGuideOverlay){
      const svg=document.createElementNS(ns,'svg');svg.setAttribute('aria-hidden','true');
      svg.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2';
      this.host.viewport().append(svg);this.artworkGuideOverlay=svg;
    }
    const origin=view.screen({x:0,y:0}),xUnit=view.screen({x:1,y:0}),yUnit=view.screen({x:0,y:1});
    const transform=`matrix(${xUnit.x-origin.x} ${xUnit.y-origin.y} ${yUnit.x-origin.x} ${yUnit.y-origin.y} ${origin.x} ${origin.y})`;
    const preview=!!this.guidePreview,geometry=this.guideGeometry;
    const radii=this.host.drawing()?this.host.ellipse():null;
    const item=items[0]!;
    const syncEllipse=()=>{
      const curve=this.artworkGuideOverlay?.querySelector('ellipse');
      if(!curve)return;
      curve.setAttribute('rx',String(radii?.rx??item.rx));
      curve.setAttribute('ry',String(radii?.ry??(item.kind==='circle'?item.rx:item.ry)));
    };
    this.artworkGuideOverlay.dataset.artworkGuides=preview?'preview':'saved';
    if(geometry?.items===items&&geometry.width===root.width&&geometry.height===root.height&&geometry.preview===preview){
      this.artworkGuideOverlay.firstElementChild?.setAttribute('transform',transform);
      syncEllipse();this.paintRulerControls(this.artworkGuideOverlay,items[0]!,stop);
      return;
    }
    this.guideGeometry={items,width:root.width,height:root.height,preview};
    // Keep line elements across handle drags. A grid has up to 27 lines;
    // replacing the group would invalidate every child on each update.
    const lines=this.artworkGuideOverlay.firstElementChild??document.createElementNS(ns,'g');
    if(!lines.parentNode)this.artworkGuideOverlay.prepend(lines);
    lines.setAttribute('transform',transform);
    let used=0;
    const element=(tag:'ellipse'|'line')=>{
      const old=lines.children[used++];
      if(old?.localName===tag)return old;
      const next=document.createElementNS(ns,tag);
      if(old)old.replaceWith(next);else lines.append(next);
      next.setAttribute('vector-effect','non-scaling-stroke');
      return next;
    };
    const appendLine=(a:Point,b:Point,color:string)=>{
      const start=a,end=b,line=element('line');
      line.setAttribute('x1',String(start.x));line.setAttribute('y1',String(start.y));
      line.setAttribute('x2',String(end.x));line.setAttribute('y2',String(end.y));
      line.setAttribute('stroke',color);line.setAttribute('stroke-width','1');
    };
    for(const item of items){
      const {x,y}=item.origin;
      const color=item.color??'#359ace';
      if(item.kind==='circle'||item.kind==='ellipse'){
        const curve=element('ellipse');
        curve.setAttribute('transform','translate('+x+' '+y+') rotate('+item.angle+')');
        curve.setAttribute('rx',String(item.rx));
        curve.setAttribute('ry',String(item.kind==='circle'?item.rx:item.ry));
        curve.setAttribute('fill','none');curve.setAttribute('stroke',color);continue;
      }
      if(item.kind.startsWith('perspective')){
        const count=item.kind==='perspective3'?3:item.kind==='perspective2'?2:1;
        for(const point of [item.origin,...item.vanishing].slice(0,count))
          for(const end of [{x:0,y:0},{x:root.width,y:0},{x:root.width,y:root.height},{x:0,y:root.height}])appendLine(point,end,color);
        continue;
      }
      const angles=axes(item);
      const length=Math.hypot(root.width,root.height)+Math.hypot(x,y);
      const offsets=item.kind==='straight'?[0]:Array.from({length:9},(_,index)=>(index-4)*item.spacing);
      for(const axis of angles){
        const sin=Math.sin(axis),cos=Math.cos(axis),dx=cos*length,dy=sin*length;
        for(const offset of offsets){
          const cx=x-sin*offset,cy=y+cos*offset;
          appendLine({x:cx-dx,y:cy-dy},{x:cx+dx,y:cy+dy},color);
        }
      }
    }
    lines.setAttribute('opacity',String(items[0]!.opacity??.45));
    while(lines.childElementCount>used)lines.lastElementChild!.remove();
    syncEllipse();
    this.paintRulerControls(this.artworkGuideOverlay,items[0]!,stop);
  }
  refresh(){
    if(this.artworkGuideOverlay||this.artworkGuides.length||this.guidePreview)this.paintArtworkGuides();
  }
  startStroke(){
    const overlay=this.artworkGuideOverlay;
    if(!overlay)return;
    overlay.querySelector('[data-ruler-handles]')?.setAttribute('display','none');
    overlay.style.opacity='.45';
    if(this.host.ellipse())this.paintArtworkGuides();
  }
  endStroke(){
    if(!this.artworkGuideOverlay)return;
    this.artworkGuideOverlay.style.opacity='1';
    this.paintArtworkGuides();
  }
  dispose(){
    this.disposed=true;
    this.stopFrame();this.release();
    this.artworkGuideOverlay?.remove();
    this.artworkGuideOverlay=null;
    this.guideGeometry=null;
    this.guidePreview=null;
  }
}
