// Atomic document-space publication for the editor. Source pixels and history
// remain owned by the drawing and display workers, respectively. A packet may
// contain dozens of independent 512px display groups: prepare each one without
// touching the visible DOM, then replace every group in one browser task.
//
// This deliberately yields during the expensive BitmapRenderer uploads, not
// between visible updates. Ordinary 128px artwork tiles are never modified.
const yieldInput=()=>new Promise(resolve=>setTimeout(resolve,0));

function retireOldCanvases(items){
  if(!items.length)return;
  // Releasing replaced GPU bitmaps can also be expensive on mobile. Keep it
  // outside the one-task visual commit, and yield between bounded chunks.
  let next=0;
  const release=()=>{
    const stop=Math.min(items.length,next+8);
    for(;next<stop;next++){
      const element=items[next];
      element.width=element.height=1;
    }
    if(next<items.length)setTimeout(release,0);
  };
  setTimeout(release,0);
}

export async function publishDocumentGroupsAtomically(presentation,groups,isCurrent=()=>true,retain=false){
  if(!Array.isArray(groups))throw Error('Invalid document display groups');
  const staged=[],seen=new Set;
  let consumed=0,stagingBatchStarted=performance.now(),yieldCount=0;
  try{
    for(let i=0;i<groups.length;i++){
      const data=groups[i];
      if(!data||typeof data.key!=='string'||seen.has(data.key)||
        !Number.isInteger(data.w)||!Number.isInteger(data.h)||data.w<1||data.h<1)
        throw Error('Invalid or duplicate display group');
      seen.add(data.key);
      const old=presentation.tiles.get(data.key);
      if(old&&(old.element.width!==data.w||old.element.height!==data.h))
        throw Error('Document group size changed');
      if(!data.flat&&(data.bitmap?.width!==data.w||data.bitmap?.height!==data.h))
        throw Error('Document group bitmap size changed');
      const element=document.createElement('canvas'),context=data.flat?null:element.getContext('bitmaprenderer');
      if(!data.flat&&!context)throw Error('Document group presentation unavailable');
      Object.assign(element.style,{
        position:'absolute',left:data.x+'px',top:data.y+'px',
        width:data.w+'px',height:data.h+'px',pointerEvents:'none',
        background:data.flat||'transparent',imageRendering:'inherit'
      });
      element.width=data.w;element.height=data.h;
      if(!data.flat)context.transferFromImageBitmap(data.bitmap);
      consumed=i+1;
      staged.push({key:data.key,x:data.x,y:data.y,w:data.w,h:data.h,element,context,flat:data.flat});
      // Yield only when the current task actually consumes a useful amount
      // of input time, or after eight uploads. A timer after EVERY 512px
      // group added dozens of task-turn delays to large Undo/Redo operations.
      // These canvases are detached; yielding here never reveals half a frame.
      // Colour-only groups own no bitmap backing. Keep the time
      // budget, but avoid a forced timer after eight cheap ownership swaps.
      if(i+1<groups.length&&(performance.now()-stagingBatchStarted>=7||(!retain&&!data.flat&&(i+1)%8===0))){
        yieldCount++;await yieldInput();stagingBatchStarted=performance.now();
        if(!isCurrent()){
          retireOldCanvases(staged.map(item=>item.element));
          return false;
        }
      }
    }
    // A history packet may become obsolete while the input thread yields.
    // Discard its prepared images rather than revealing an old revision.
    if(!isCurrent()){
      retireOldCanvases(staged.map(item=>item.element));
      return false;
    }
    // No await/rAF between replacements. The browser paints only after this
    // task returns, so all groups switch on the same visible frame.
    const oldCanvases=[];
    // Match the display worker. At most eight live bitmaps per side of
    // a full colour change. A CSS swatch does not own a rendering context.
    const light=groups.length<=64&&staged.filter(item=>!item.flat).length<=8&&
      staged.filter(item=>!presentation.tiles.get(item.key)?.flat).length<=8;
    const prior=retain&&(groups.length<=16||light)?new Map():null;
    for(const item of staged){
      const old=presentation.tiles.get(item.key);
      if(prior)prior.set(item.key,old);
      if(old){old.element.replaceWith(item.element);if(!prior)oldCanvases.push(old.element);}
      else{(presentation.groupRoot??presentation.element).append(item.element);presentation.bytes+=item.w*item.h*4;}
      presentation.tiles.set(item.key,item);
      presentation.dirty?.set(item.key,item);
    }
    if(retain)presentation.prior=prior;
    presentation.peakBytes=Math.max(presentation.peakBytes,presentation.bytes);
    presentation.lastAtomicDisplay={groups:staged.length,yields:yieldCount};
    retireOldCanvases(oldCanvases);
    return true;
  }catch(error){
    // Staging must not mutate visible pixels even if an upload fails.
    retireOldCanvases(staged.map(item=>item.element));
    throw error;
  }finally{
    for(let i=consumed;i<groups.length;i++)groups[i]?.bitmap?.close?.();
  }
}
