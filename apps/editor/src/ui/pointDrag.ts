type PointDrag={
  move:(event:PointerEvent)=>void;
  finish:(cancelled:boolean)=>void;
};

/** A chart owns one point until release. Only actual movement edits a grabbed
 * point, so tapping near a handle selects it without snapping it to the tap. */
export function bindPointDrag(target:HTMLElement|SVGSVGElement,begin:(event:PointerEvent)=>PointDrag|undefined){
  let active=false;
  target.onpointerdown=down=>{
    if(active||!down.isPrimary||down.button!==0)return;
    const id=down.pointerId;
    try{target.setPointerCapture(id);}catch{return;}
    const drag=begin(down);
    if(!drag){target.releasePointerCapture(id);return;}
    down.preventDefault();
    active=true;
    let x=down.clientX,y=down.clientY;
    const events=new AbortController(),options={signal:events.signal,capture:true};
    const move=(event:PointerEvent)=>{
      if(event.pointerId!==id||event.clientX===x&&event.clientY===y)return;
      x=event.clientX;y=event.clientY;
      drag.move(event);
    };
    const finish=(cancelled:boolean)=>{
      events.abort();active=false;
      if(target.hasPointerCapture(id))target.releasePointerCapture(id);
      drag.finish(cancelled);
    };
    document.addEventListener('pointermove',move,options);
    document.addEventListener('pointerup',event=>{
      if(event.pointerId!==id)return;
      move(event);finish(false);
    },options);
    document.addEventListener('pointercancel',event=>{if(event.pointerId===id)finish(true);},options);
    // Replacing the SVG's children is normal. Lost capture only matters for
    // the graph itself, or the document if the panel was detached.
    document.addEventListener('lostpointercapture',event=>{
      if(event.pointerId===id&&(event.target===target||event.target===document))finish(true);
    },options);
    window.addEventListener('blur',()=>finish(true),{signal:events.signal});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)finish(true);},options);
  };
  return ()=>active;
}
