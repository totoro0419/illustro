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
  const placements=new Map<string,FloatPlacement>();
  const suspended=new Set<string>();
  const controls=new Map<HTMLElement,{handle:HTMLButtonElement;resize:HTMLButtonElement;returnButton:HTMLButtonElement}>();
  function save(){try{localStorage.setItem(KEY,JSON.stringify([...placements.values()]));}catch{/* unsupported storage */}}
  function availableSpace(){
    const area=document.getElementById('canvasArea')?.getBoundingClientRect();
    if(!area?.width||!area.height)return {left:8,top:8,right:innerWidth-8,bottom:innerHeight-8};
    // The canvas area also contains the action strip in Studio. Do not
    // let floating panels block persistent creation/display controls.
    const strip=document.getElementById('studioTarget')?.getBoundingClientRect();
    const controls=document.querySelector<HTMLElement>('.drawing-controls')?.getBoundingClientRect();
    const top=strip?.height?Math.max(area.top,strip.bottom):area.top;
    const bottom=controls?.height?Math.min(area.bottom,controls.top):area.bottom;
    return {left:area.left+8,top:top+8,right:area.right-8,bottom:bottom-8};
  }
  function canFloat(){
    const space=availableSpace();
    return space.right-space.left>=240&&space.bottom-space.top>=170;
  }
  function enforce(box:HTMLElement,placement:FloatPlacement):FloatPlacement{
    const space=availableSpace();
    const width=clamp(Math.round(placement.width),240,Math.max(240,space.right-space.left));
    const height=clamp(Math.round(placement.height),170,Math.max(170,space.bottom-space.top));
    const x=clamp(Math.round(placement.x),space.left,Math.max(space.left,space.right-width));
    const y=clamp(Math.round(placement.y),space.top,Math.max(space.top,space.bottom-height));
    box.style.left=x+'px';box.style.top=y+'px';box.style.width=width+'px';box.style.height=height+'px';
    return {id:placement.id,x,y,width,height};
  }
  function dock(box:HTMLElement,persist=true,preserve=false){
    if(!isFloat(box))return;
    const id=box.dataset.boxId??'';
    box.classList.remove('c04-panel-float');
    box.style.removeProperty('left');box.style.removeProperty('top');box.style.removeProperty('width');box.style.removeProperty('height');
    const slot=slots.get(id);
    if(slot?.isConnected)slot.replaceWith(box);
    else stack.append(box);
    slot?.remove();slots.delete(id);if(preserve)suspended.add(id);else{placements.delete(id);suspended.delete(id);}
    const actions=controls.get(box);
    if(actions){actions.handle.hidden=true;actions.resize.hidden=true;actions.returnButton.hidden=true;}
    const menu=box.querySelector<HTMLElement>('.box-more-menu');
    menu?.querySelector<HTMLButtonElement>('.c04-float-menu')?.replaceChildren(document.createTextNode('パネルを持ち出す'));
    if(persist)save();
    document.dispatchEvent(new Event('illustro:panel-placement-change'));
  }
  function float(box:HTMLElement,initial?:FloatPlacement,persist=true){
    const id=box.dataset.boxId;if(!id)return;
    if(!canFloat()){if(initial){placements.set(id,initial);suspended.add(id);}dock(box,persist,!!initial);return;}
    suspended.delete(id);
    const current=box.getBoundingClientRect();
    if(!isFloat(box)){
      const slot=document.createElement('div');slot.className='c04-panel-placeholder';
      slot.dataset.placeholderFor=id;
      const title=box.querySelector('.box-name')?.textContent??'パネル';
      slot.textContent=title+'（持ち出し中）';
      const back=document.createElement('button');back.type='button';back.textContent='元に戻す';back.onclick=()=>dock(box);
      slot.append(back);box.replaceWith(slot);document.body.append(box);slots.set(id,slot);
      box.classList.add('c04-panel-float');
      box.hidden=false;
    }
    const pos=initial??{id,x:Math.max(8,Math.min(innerWidth-320-8,current.left)),y:Math.max(8,Math.min(innerHeight-360-8,current.top)),width:Math.max(240,Math.min(360,current.width)),height:360};
    placements.set(id,enforce(box,pos));
    const actions=controls.get(box);
    if(actions){actions.handle.hidden=false;actions.resize.hidden=false;actions.returnButton.hidden=false;}
    box.querySelector<HTMLElement>('.box-body')?.removeAttribute('hidden');
    const toggle=box.querySelector<HTMLButtonElement>('.box-toggle');
    if(toggle){toggle.setAttribute('aria-expanded','true');toggle.disabled=false;}
    const menu=box.querySelector<HTMLElement>('.box-more-menu');
    menu?.querySelector<HTMLButtonElement>('.c04-float-menu')?.replaceChildren(document.createTextNode('元の作業欄に戻す'));
    if(persist)save();
    document.dispatchEvent(new Event('illustro:panel-placement-change'));
  }
  function snap(box:HTMLElement,p:FloatPlacement):FloatPlacement{
    const space=availableSpace(),threshold=14;
    const xs=[space.left,space.right-p.width],ys=[space.top,space.bottom-p.height];
    for(const other of all()){
      if(other===box||!isFloat(other)||!other.checkVisibility())continue;
      const r=other.getBoundingClientRect();
      if(p.y+p.height>=r.top-20&&p.y<=r.bottom+20)xs.push(r.left,r.right-p.width,r.left-p.width-6,r.right+6);
      if(p.x+p.width>=r.left-20&&p.x<=r.right+20)ys.push(r.top,r.bottom-p.height,r.top-p.height-6,r.bottom+6);
    }
    const nearest=(value:number,targets:number[])=>targets.reduce((best,target)=>Math.abs(target-value)<Math.abs(best-value)?target:best,Infinity);
    const x=nearest(p.x,xs),y=nearest(p.y,ys);
    return {...p,x:Math.abs(x-p.x)<=threshold?x:p.x,y:Math.abs(y-p.y)<=threshold?y:p.y};
  }
  function dragButton(button:HTMLButtonElement,box:HTMLElement,resize:boolean){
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
      const next=resize?{...old,width:old.width+deltaX,height:old.height+deltaY}:{...old,x:old.x+deltaX,y:old.y+deltaY};
      placements.set(old.id,enforce(box,resize?next:snap(box,next)));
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
      placements.set(id,enforce(box,resize?{...previous,width:previous.width+dx,height:previous.height+dy}:{...previous,x:previous.x+dx,y:previous.y+dy}));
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
      if(isFloat(box))dock(box);else if(canFloat())float(box);else return;
      menu.hidden=true;
      box.querySelector('.box-more')?.setAttribute('aria-expanded','false');
    };
    menu.append(command);
    const handle=document.createElement('button');
    handle.type='button';handle.hidden=true;handle.className='c04-float-handle';
    handle.textContent='移動';handle.title='ドラッグで移動、矢印キーでも移動';
    const returnButton=document.createElement('button');
    returnButton.type='button';returnButton.hidden=true;returnButton.className='c04-float-return';
    returnButton.textContent='元の位置へ';
    returnButton.onclick=()=>{
      dock(box);
      (box.querySelector<HTMLElement>('.box-more')?.checkVisibility()
        ?box.querySelector<HTMLElement>('.box-more'):document.getElementById('allFeatures'))?.focus({preventScroll:true});
    };
    const resize=document.createElement('button');
    resize.type='button';resize.hidden=true;resize.className='c04-float-resize';
    resize.textContent='↘';resize.title='ドラッグで幅と高さを変更、矢印キーでも変更';
    heading.append(handle,returnButton);box.append(resize);
    controls.set(box,{handle,resize,returnButton});dragButton(handle,box,false);dragButton(resize,box,true);
    // The heading itself can detach a docked panel or move a floating one.
    // Buttons, controls and ordinary scrolling are unaffected.
    heading.classList.add('c04-panel-drag-heading');
    let drag:{pointer:number;x:number;y:number;old:FloatPlacement;started:boolean;wasFloat:boolean}|null=null;
    heading.addEventListener('pointerdown',e=>{
      if(drag||!e.isPrimary||e.button!==0||!(e.target instanceof Element)||e.target.closest('button,input,select,summary')||!canFloat())return;
      const r=box.getBoundingClientRect();const id=box.dataset.boxId!;
      const old=placements.get(id)??{id,x:r.left,y:r.top,width:Math.max(240,Math.min(340,r.width)),height:Math.min(360,Math.max(170,r.height))};
      drag={pointer:e.pointerId,x:e.clientX,y:e.clientY,old,started:false,wasFloat:isFloat(box)};
    });
    document.addEventListener('pointermove',e=>{
      const d=drag;if(!d||d.pointer!==e.pointerId)return;
      const dx=e.clientX-d.x,dy=e.clientY-d.y;
      if(!d.started){if(Math.hypot(dx,dy)<9)return;d.started=true;
        if(!d.wasFloat)float(box,{...d.old,x:d.old.x+dx,y:d.old.y+dy},false);
        try{heading.setPointerCapture(e.pointerId);}catch{/* pointer may be released */}
        box.classList.add('c04-panel-moving');
      }
      if(!isFloat(box))return;e.preventDefault();e.stopPropagation();
      placements.set(d.old.id,enforce(box,snap(box,{...d.old,x:d.old.x+dx,y:d.old.y+dy})));
    },true);
    const finishHeading=(e:PointerEvent,cancel:boolean)=>{
      const d=drag;if(!d||d.pointer!==e.pointerId)return;drag=null;
      if(!d.started)return;box.classList.remove('c04-panel-moving');
      if(cancel){if(d.wasFloat)placements.set(d.old.id,enforce(box,d.old));else dock(box,false);}
      save();if(heading.hasPointerCapture(e.pointerId))heading.releasePointerCapture(e.pointerId);
    };
    document.addEventListener('pointerup',e=>finishHeading(e,false),true);
    document.addEventListener('pointercancel',e=>finishHeading(e,true),true);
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
