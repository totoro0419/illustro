/** C04 UI-002: movable, resizable panels, separate from artwork operations. */
export type FloatPlacement=Readonly<{id:string;x:number;y:number;width:number;height:number}>;
export type FloatingPanelService=Readonly<{
  snapshot:()=>readonly FloatPlacement[];
  restore:(placements:readonly FloatPlacement[])=>void;
  reset:()=>void;
}>;
const KEY='illustro.c04.floating-panels.v1';
const selector='.workspace-box[data-box-id]';

function safeRead(){
  try{const stored=JSON.parse(localStorage.getItem(KEY)||'[]') as unknown;
    return parsePlacements(stored);}catch{return [];}
}
function parsePlacements(value:unknown):FloatPlacement[]{
  if(!Array.isArray(value)||value.length>32)throw Error('パネル位置の数が正しくありません。');
  const found=new Set<string>();
  return value.map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))throw Error('パネル位置が不正です。');
    const data=item as Record<string,unknown>;
    if(typeof data.id!=='string'||!data.id||data.id.length>80||found.has(data.id))throw Error('パネルIDが不正です。');
    found.add(data.id);
    for(const key of ['x','y','width','height'])if(typeof data[key]!=='number'||!Number.isFinite(data[key]))throw Error('パネル位置の数値が不正です。');
    return {id:data.id,x:data.x as number,y:data.y as number,width:data.width as number,height:data.height as number};
  });
}
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
const all=()=>[...document.querySelectorAll<HTMLElement>(selector)];
const isFloat=(box:HTMLElement)=>box.classList.contains('c04-panel-float');
export function installFloatingPanels():FloatingPanelService{
  const anchor=document.getElementById('boxStack');
  if(!anchor)return {snapshot:()=>[],restore:()=>{},reset:()=>{}};
  const stack=anchor;
  const slots=new Map<string,HTMLElement>();
  const beforeFloatOpen=new Map<string,boolean>();
  const placements=new Map<string,FloatPlacement>();
  const suspended=new Set<string>();
  const controls=new Map<HTMLElement,{grip:HTMLButtonElement;resize:HTMLButtonElement}>();
  const lastDock=new Map<string,{x:number;y:number;width:number;height:number}>();
  const guide=document.createElement('div');guide.className='c04-magnet-guide';guide.hidden=true;guide.ariaHidden='true';document.body.append(guide);
  const railGuide=document.createElement('div');railGuide.className='c04-magnet-line';railGuide.hidden=true;railGuide.ariaHidden='true';document.body.append(railGuide);
  let activeDrag=false,blockClickUntil=0;
  let insertion:HTMLElement|null=null;
  const clearInsertion=()=>{insertion?.removeAttribute('data-panel-insert');insertion=null;};
  document.addEventListener('pointerdown',()=>{blockClickUntil=0;},true);
  document.addEventListener('click',e=>{if(e.detail!==0&&performance.now()<blockClickUntil){e.preventDefault();e.stopImmediatePropagation();blockClickUntil=0;}},true);
  function save(){try{localStorage.setItem(KEY,JSON.stringify([...placements.values()]));}catch{/* unsupported storage */}}
  // Stable screen-space bounds: the canvas rectangle changes when the dock
  // opens/closes. Neither the drag origin nor the free-floating bounds may
  // depend on that changing rectangle.
  function availableSpace(){
    const rail=document.querySelector<HTMLElement>('.rail')?.getBoundingClientRect();
    const topbar=document.querySelector<HTMLElement>('.topbar')?.getBoundingClientRect();
    const bottom=document.querySelector<HTMLElement>('.drawing-controls')?.getBoundingClientRect();
    const fixed=document.querySelector<HTMLElement>('.fixed-workspace-actions')?.getBoundingClientRect();
    const leftHand=document.body.classList.contains('workspace-left-handed');
    const railWidth=rail?.width??0;
    return {left:(leftHand?0:railWidth)+8,top:(topbar?.bottom??0)+8,
      right:innerWidth-(leftHand?railWidth:0)-8,
      bottom:Math.min(innerHeight,bottom?.top??innerHeight,fixed?.top??innerHeight)-8};
  }
  function canFloat(){
    const space=availableSpace();
    return space.right-space.left>=240&&space.bottom-space.top>=170;
  }
  function paintPosition(box:HTMLElement,p:FloatPlacement):FloatPlacement{
    box.style.left=p.x+'px';box.style.top=p.y+'px';box.style.width=p.width+'px';box.style.height=p.height+'px';return p;
  }
  // ONLY settled positions and explicit resize operations are constrained.
  function enforce(box:HTMLElement,placement:FloatPlacement):FloatPlacement{
    const space=availableSpace();
    const width=clamp(Math.round(placement.width),240,Math.max(240,space.right-space.left));
    const height=clamp(Math.round(placement.height),170,Math.max(170,space.bottom-space.top));
    const x=clamp(Math.round(placement.x),space.left,Math.max(space.left,space.right-width));
    const y=clamp(Math.round(placement.y),space.top,Math.max(space.top,space.bottom-height));
    return paintPosition(box,{id:placement.id,x,y,width,height});
  }
  function dock(box:HTMLElement,persist=true,preserve=false){
    if(!isFloat(box))return;
    const id=box.dataset.boxId??'';
    box.classList.remove('c04-panel-float');
    box.style.removeProperty('left');box.style.removeProperty('top');box.style.removeProperty('width');box.style.removeProperty('height');
    const scroll=stack.scrollTop;
    const slot=slots.get(id);
    if(slot?.isConnected)slot.replaceWith(box);
    else stack.append(box);
    slot?.remove();slots.delete(id);if(preserve)suspended.add(id);else{placements.delete(id);suspended.delete(id);}
    const actions=controls.get(box);
    if(actions)actions.resize.hidden=true;
    const wasOpen=beforeFloatOpen.get(id);
    if(wasOpen!==undefined){const body=box.querySelector<HTMLElement>('.box-body'),toggle=box.querySelector<HTMLButtonElement>('.box-toggle');if(body)body.hidden=!wasOpen;toggle?.setAttribute('aria-expanded',String(wasOpen));beforeFloatOpen.delete(id);}
    stack.scrollTop=scroll;
    const menu=box.querySelector<HTMLElement>('.box-more-menu');
    menu?.querySelector<HTMLButtonElement>('.c04-float-menu')?.replaceChildren(document.createTextNode('パネルを持ち出す'));
    if(persist)save();
    document.dispatchEvent(new Event('illustro:panel-placement-change'));
  }
  function float(box:HTMLElement,initial?:FloatPlacement,persist=true,dragging=false){
    const id=box.dataset.boxId;if(!id)return;
    if(!canFloat()){if(initial){placements.set(id,initial);suspended.add(id);}dock(box,persist,!!initial);return;}
    suspended.delete(id);
    const current=box.getBoundingClientRect();
    if(!isFloat(box)){
      beforeFloatOpen.set(id,!box.querySelector<HTMLElement>('.box-body')?.hidden);
      const dockRect=document.getElementById('rightDock')?.getBoundingClientRect();
      if(dockRect&&dockRect.width>0&&dockRect.height>0)lastDock.set(id,{x:dockRect.x,y:dockRect.y,width:dockRect.width,height:dockRect.height});
      const slot=document.createElement('div');slot.className='c04-panel-placeholder';
      slot.dataset.placeholderFor=id;
      // Invisible position marker preserves the saved order, not a UI row.
      slot.setAttribute('aria-hidden','true');slot.hidden=true;
      box.replaceWith(slot);document.body.append(box);slots.set(id,slot);
      box.classList.add('c04-panel-float');
      box.hidden=false;
    }
    const pos=initial??{id,x:Math.max(8,Math.min(innerWidth-320-8,current.left)),y:Math.max(8,Math.min(innerHeight-360-8,current.top)),width:Math.max(240,Math.min(360,current.width)),height:360};
    if(dragging){
      const space=availableSpace();
      paintPosition(box,{...pos,width:clamp(pos.width,240,space.right-space.left),height:clamp(pos.height,170,space.bottom-space.top)});
    }else placements.set(id,enforce(box,pos));
    const actions=controls.get(box);
    if(actions)actions.resize.hidden=false;
    box.querySelector<HTMLElement>('.box-body')?.removeAttribute('hidden');
    const toggle=box.querySelector<HTMLButtonElement>('.box-toggle');
    if(toggle){toggle.setAttribute('aria-expanded','true');toggle.disabled=false;}
    const menu=box.querySelector<HTMLElement>('.box-more-menu');
    menu?.querySelector<HTMLButtonElement>('.c04-float-menu')?.replaceChildren(document.createTextNode('元の作業欄に戻す'));
    if(persist)save();
    document.dispatchEvent(new Event('illustro:panel-placement-change'));
  }
  type Magnet={x?:number|undefined;y?:number|undefined};
  const hideGuides=()=>{guide.hidden=true;railGuide.hidden=true;clearInsertion();};
  function showLine(axis:'x'|'y',at:number,from:number,to:number){
    railGuide.hidden=false;railGuide.dataset.axis=axis;
    railGuide.style.left=(axis==='x'?at:from)+'px';
    railGuide.style.top=(axis==='x'?from:at)+'px';
    railGuide.style.width=(axis==='x'?2:Math.max(2,to-from))+'px';
    railGuide.style.height=(axis==='x'?Math.max(2,to-from):2)+'px';
  }
  // Magnetic capture and release use distinct thresholds. A panel sticks to
  // a real edge, not just a clamp at the edge of the available rectangle.
  function snap(box:HTMLElement,p:FloatPlacement,lock:Magnet,show=true):FloatPlacement{
    const space=availableSpace(),capture=26,release=44;
    const xs=[space.left,space.right-p.width],ys=[space.top,space.bottom-p.height];
    for(const other of all()){
      if(other===box||!isFloat(other)||!other.checkVisibility())continue;
      const r=other.getBoundingClientRect();
      if(p.y+p.height>=r.top-24&&p.y<=r.bottom+24)xs.push(r.left,r.right-p.width,r.left-p.width,r.right);
      if(p.x+p.width>=r.left-24&&p.x<=r.right+24)ys.push(r.top,r.bottom-p.height,r.top-p.height,r.bottom);
    }
    const pick=(value:number,targets:number[],old:number|undefined,min:number,max:number)=>{
      const possible=targets.filter(t=>t>=min-1&&t<=max+1);
      if(old!==undefined&&possible.some(t=>Math.abs(t-old)<1)&&Math.abs(value-old)<=release)return old;
      let best:number|undefined;
      for(const target of possible)if(Math.abs(value-target)<=capture&&(best===undefined||Math.abs(value-target)<Math.abs(value-best)))best=target;
      return best;
    };
    lock.x=pick(p.x,xs,lock.x,space.left,space.right-p.width);
    lock.y=pick(p.y,ys,lock.y,space.top,space.bottom-p.height);
    const next={...p,x:lock.x??p.x,y:lock.y??p.y};
    if(show){
      railGuide.hidden=true;
      if(lock.x!==undefined){
        const x=Math.abs(lock.x-(space.right-p.width))<1?lock.x+p.width:lock.x;
        showLine('x',x,Math.max(space.top,next.y),Math.min(space.bottom,next.y+p.height));
      }else if(lock.y!==undefined){
        const y=Math.abs(lock.y-(space.bottom-p.height))<1?lock.y+p.height:lock.y;
        showLine('y',y,Math.max(space.left,next.x),Math.min(space.right,next.x+p.width));
      }
    }
    box.dataset.magnet=lock.x!==undefined||lock.y!==undefined?'true':'false';
    return next;
  }
  function dockRegion(box:HTMLElement){
    const r=document.getElementById('rightDock')?.getBoundingClientRect(),id=box.dataset.boxId??'';
    if(r&&r.width>100&&r.height>100&&document.getElementById('rightDock')?.classList.contains('open'))
      return {x:r.x,y:r.y,width:r.width,height:r.height};
    const old=lastDock.get(id);
    if(old&&old.x>=0&&old.x+old.width<=innerWidth+2&&old.y+old.height<=innerHeight+2)return old;
    const space=availableSpace(),left=document.body.classList.contains('workspace-left-handed');
    const wanted=parseFloat(getComputedStyle(document.body).getPropertyValue('--studio-dock-width'))||340;
    const w=Math.min(wanted,innerWidth*.72,innerWidth-48);
    return {x:left?0:innerWidth-w,y:space.top,width:w,height:Math.max(100,space.bottom-space.top)};
  }
  function nearDock(box:HTMLElement,x:number,y:number,latched=false){
    const r=dockRegion(box),left=document.body.classList.contains('workspace-left-handed'),radius=latched?52:36;
    const center=r.x+r.width/2,outer=left?r.x:r.x+r.width;
    return y>=r.y-16&&y<=r.y+r.height+16&&(Math.abs(x-center)<=radius||Math.abs(x-outer)<=radius||(left?x<=center:x>=center));
  }
  function showDockGuide(box:HTMLElement){
    const r=dockRegion(box);
    railGuide.hidden=true;guide.hidden=false;
    guide.style.left=r.x+'px';guide.style.top=r.y+'px';guide.style.width=r.width+'px';guide.style.height=r.height+'px';

  }
  function markInsertion(box:HTMLElement,y:number){
    clearInsertion();
    const nodes=[...stack.children].filter((n):n is HTMLElement=>n instanceof HTMLElement&&n.checkVisibility()&&
      (n.dataset.boxId??n.dataset.placeholderFor)!==box.dataset.boxId);
    if(!nodes.length)return;
    const rect=stack.getBoundingClientRect();
    if(y<rect.top+34)stack.scrollTop-=18;
    else if(y>rect.bottom-34)stack.scrollTop+=18;
    insertion=nodes.find(n=>{const r=n.getBoundingClientRect();return y<r.top+r.height/2;})??nodes[nodes.length-1]!;
    const r=insertion.getBoundingClientRect();
    insertion.dataset.panelInsert=y<r.top+r.height/2?'before':'after';
  }
  function reconnect(box:HTMLElement,target?:HTMLElement|null,side?:string){
    // Returning a panel never navigates to it or opens the dock.
    const scroll=stack.scrollTop;
    dock(box,false);
    if(target?.parentElement===stack&&target!==box){
      stack.insertBefore(box,side==='after'?target.nextSibling:target);
      document.dispatchEvent(new Event('illustro:panel-order-change'));
    }
    stack.scrollTop=scroll;
  }
  function installResize(button:HTMLButtonElement,box:HTMLElement){
    let drag:{pointer:number;x:number;y:number;original:FloatPlacement}|null=null;
    button.addEventListener('pointerdown',event=>{
      if(event.button!==0||!isFloat(box))return;
      const id=box.dataset.boxId??'',original=placements.get(id);if(!original)return;
      event.preventDefault();event.stopPropagation();
      drag={pointer:event.pointerId,x:event.clientX,y:event.clientY,original};
      button.setPointerCapture(event.pointerId);
    });
    button.addEventListener('pointermove',event=>{
      if(!drag||!isFloat(box)||event.pointerId!==drag.pointer)return;
      const deltaX=event.clientX-drag.x,deltaY=event.clientY-drag.y;
      const old=drag.original;
      const next={...old,width:old.width+deltaX,height:old.height+deltaY};
      placements.set(old.id,enforce(box,next));
    });
    const finish=(cancel:boolean)=>{
      if(!drag)return;
      const original=drag.original;drag=null;
      if(!isFloat(box))return;
      if(cancel)placements.set(original.id,enforce(box,original));
      save();
    };
    button.addEventListener('pointerup',()=>finish(false));
    button.addEventListener('pointercancel',()=>finish(true));
    button.addEventListener('lostpointercapture',()=>finish(true));
    button.addEventListener('keydown',event=>{
      if(!isFloat(box)||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key))return;
      const id=box.dataset.boxId??'',previous=placements.get(id);if(!previous)return;
      event.preventDefault();
      const amount=event.shiftKey?40:10;
      const dx=event.key==='ArrowLeft'?-amount:event.key==='ArrowRight'?amount:0;
      const dy=event.key==='ArrowUp'?-amount:event.key==='ArrowDown'?amount:0;
      placements.set(id,enforce(box,{...previous,width:previous.width+dx,height:previous.height+dy}));
      save();
    });
  }
  for(const box of all()){
    const menu=box.querySelector<HTMLElement>('.box-more-menu');
    const heading=box.querySelector<HTMLElement>('.box-heading');
    if(!menu||!heading||!box.dataset.boxId)continue;
    const command=document.createElement('button');command.type='button';command.className='c04-float-menu';
    command.textContent='パネルを持ち出す';
    command.onclick=()=>{
      if(isFloat(box)){reconnect(box);save();}else if(canFloat())float(box);else return;
      menu.hidden=true;
      box.querySelector('.box-more')?.setAttribute('aria-expanded','false');
    };
    menu.append(command);
    // The existing three-dot menu is the single drag grip. Short presses
    // deliberately keep shellBehavior's original click/menu binding.
    const grip=heading.querySelector<HTMLButtonElement>('.box-more')!;
    heading.classList.add('c04-panel-drag-heading');grip.classList.add('c04-float-handle');
    grip.title='短押しでメニュー、ドラッグで移動・取り外し・接続';
    const resize=document.createElement('button');
    resize.type='button';resize.hidden=true;resize.className='c04-float-resize';
    resize.textContent='↘';resize.title='ドラッグで幅と高さを変更、矢印キーでも変更';
    box.append(resize);controls.set(box,{grip,resize});installResize(resize,box);
    let drag:{pointer:number;x:number;y:number;old:FloatPlacement;started:boolean;wasFloat:boolean;offsetY:number;offsetX:number;leftDock:boolean;dockTarget:boolean;lock:Magnet;raw:FloatPlacement;settled:FloatPlacement}|null=null;
    grip.addEventListener('pointerdown',e=>{
      if(drag||activeDrag||!e.isPrimary||e.button!==0)return;
      const r=box.getBoundingClientRect(),id=box.dataset.boxId!;
      const old=placements.get(id)??{id,x:r.left,y:r.top,width:Math.max(240,Math.min(340,r.width)),height:Math.min(360,Math.max(170,r.height))};
      const g=grip.getBoundingClientRect();
      drag={pointer:e.pointerId,x:e.clientX,y:e.clientY,old,started:false,wasFloat:isFloat(box),offsetY:e.clientY-r.top,offsetX:e.clientX-(g.left+g.width/2),leftDock:!nearDock(box,e.clientX,e.clientY),dockTarget:false,lock:{},raw:old,settled:old};
    });
    document.addEventListener('pointermove',e=>{
      const d=drag;if(!d||d.pointer!==e.pointerId)return;
      const dx=e.clientX-d.x,dy=e.clientY-d.y;
      if(!d.started){
        if(Math.hypot(dx,dy)<9)return;
        if(!canFloat()){drag=null;blockClickUntil=performance.now()+350;return;}
        d.started=true;activeDrag=true;
        menu.hidden=true;grip.setAttribute('aria-expanded','false');
        // Stable capture target survives reparenting and crossing the dock.
        try{document.body.setPointerCapture(e.pointerId);}catch{/* pointer may be released */}
        if(!d.wasFloat)float(box,{...d.old,x:e.clientX-d.old.width/2-d.offsetX,y:e.clientY-d.offsetY},false,true);
        box.classList.add('c04-panel-moving');
      }
      if(!isFloat(box))return;
      e.preventDefault();e.stopPropagation();
      const rect=box.getBoundingClientRect();
      const candidate={id:d.old.id,width:rect.width,height:rect.height,x:e.clientX-rect.width/2-d.offsetX,y:e.clientY-d.offsetY};
      // The actual panel follows every pointer sample, even over a dock,
      // beyond the canvas edge, or past a magnet. Snap is a drop proposal.
      d.raw=paintPosition(box,candidate);
      const inDock=nearDock(box,e.clientX,e.clientY,d.dockTarget);
      if(!inDock)d.leftDock=true;
      // Vertical motion while still inside the dock is a reorder gesture.
      const verticalReorder=!d.wasFloat&&!d.leftDock&&Math.abs(dy)>18&&Math.abs(dy)>Math.abs(dx)*1.35;
      d.dockTarget=(d.leftDock||verticalReorder)&&inDock;
      if(d.dockTarget){
        d.lock={};d.settled=candidate;showDockGuide(box);markInsertion(box,e.clientY);box.dataset.magnet='dock';
      }else{
        clearInsertion();guide.hidden=true;d.settled=snap(box,candidate,d.lock);
      }
    },true);
    const finishGrip=(e:PointerEvent,cancel:boolean)=>{
      const d=drag;if(!d||d.pointer!==e.pointerId)return;drag=null;
      if(!d.started){
        // Touch browsers may suppress a compatibility click after scrolling a
        // dock into view. A stationary tap on the grip has one explicit action.
        if(!cancel&&e.pointerType!=='mouse'&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<9){
          e.preventDefault();e.stopPropagation();blockClickUntil=performance.now()+450;grip.click();
        }
        return;
      }
      const target=insertion,side=target?.dataset.panelInsert;
      activeDrag=false;blockClickUntil=performance.now()+350;hideGuides();box.classList.remove('c04-panel-moving');delete box.dataset.magnet;
      if(cancel){if(d.wasFloat)placements.set(d.old.id,enforce(box,d.old));else dock(box,false);}
      else if(d.dockTarget)reconnect(box,target,side);
      else placements.set(d.old.id,enforce(box,d.settled));
      save();
      if(document.body.hasPointerCapture(e.pointerId))document.body.releasePointerCapture(e.pointerId);
    };
    document.addEventListener('pointerup',e=>finishGrip(e,false),true);
    document.addEventListener('pointercancel',e=>finishGrip(e,true),true);
    // Moving the grip to document.body may emit lostpointercapture for the
    // old touch capture. The document pointerup/cancel handlers own finish.
    grip.addEventListener('keydown',e=>{
      if(!isFloat(box)||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
      const id=box.dataset.boxId??'',old=placements.get(id);if(!old)return;
      e.preventDefault();const n=e.shiftKey?40:10;
      const next={...old,x:old.x+(e.key==='ArrowRight'?n:e.key==='ArrowLeft'?-n:0),y:old.y+(e.key==='ArrowDown'?n:e.key==='ArrowUp'?-n:0)};
      placements.set(id,enforce(box,next));save();
    });
  }
  function restore(input:readonly FloatPlacement[]){
    const validated=parsePlacements(input);
    const expected=new Map(validated.map(p=>[p.id,p]));
    for(const box of all()){
      const id=box.dataset.boxId??'',next=expected.get(id);
      if(next)float(box,next,false);
      else{dock(box,false);placements.delete(id);suspended.delete(id);}
    }
    save();
  }
  function reset(){restore([]);}
  const saved=safeRead();
  restore(saved);
  let pendingLayout=0;
  const reconcileLayout=()=>{
    if(pendingLayout)return;
    pendingLayout=window.requestAnimationFrame(()=>{
      pendingLayout=0;
      const area=document.getElementById('canvasArea')?.getBoundingClientRect();
      // Do not erase saved positions while the editor is hidden on Home.
      if(!area?.width||!area.height||document.body.classList.contains('illustro-focus-mode'))return;
      if(activeDrag)return;
      const fits=canFloat();
      const before=JSON.stringify([...placements.values()]);
      for(const box of all()){
        if(isFloat(box)){
          if(!fits)dock(box,false,true);
          else{
            const pos=placements.get(box.dataset.boxId??'');
            if(pos)placements.set(pos.id,enforce(box,pos));
          }
        }
        else if(fits&&suspended.has(box.dataset.boxId??'')){
          const pos=placements.get(box.dataset.boxId??'');if(pos)float(box,pos,false);
        }
        const command=box.querySelector<HTMLButtonElement>('.c04-float-menu');
        if(command){
          command.disabled=!fits&&!isFloat(box);
          command.title=command.disabled?'描画領域が狭いため、パネルは作業欄で使用してください。':'';
        }
      }
      if(before!==JSON.stringify([...placements.values()]))save();
    });
  };
  window.addEventListener('resize',reconcileLayout);
  const canvasArea=document.getElementById('canvasArea');
  if(canvasArea&&typeof ResizeObserver!=='undefined')new ResizeObserver(reconcileLayout).observe(canvasArea);
  // Handedness can move the canvas without changing its size.
  new MutationObserver(reconcileLayout).observe(document.body,{attributes:true,attributeFilter:['class']});
  reconcileLayout();
  return {snapshot:()=>[...placements.values()],restore,reset};
}
