// Install once in an empty test page. Each click records the first accepted
// image and the following browser animation frame. The latter is not scanout.
export function measureHistoryClicks(){
   const {renderer:r}=window.__illustroPerformance.probe();
   const now=()=>performance.now(),details=window.reactions=[];
   let start,current;
   const at=(k)=>{if(current)current[k]=+(now()-start).toFixed(2)};
   document.addEventListener('click',e=>{
    if(!['undo','redo'].includes(e.target.id))return;
    start=now();current={direction:e.target.id};details.push(current);
   },true);
   const saved=r.call.bind(r);
   r.call=async function(method,...args){
    if(method!=='navigate'&&method!=='restore')return saved(method,...args);
    at('sent');const state=await saved(method,...args);at('returned');return state;
   };
   const send=r.acknowledgePicture.bind(r);
   r.acknowledgePicture=(data)=>{
    if(data.accepted&&current&&!current.installed){
      at('installed');const measurement=current,origin=start;
      requestAnimationFrame(()=>measurement.raf=+(performance.now()-origin).toFixed(2));
    }
    return send(data);
   };
   const swap=r.documentPresentation.swap.bind(r.documentPresentation);
   r.documentPresentation.swap=()=>{at('swap');return swap();};
   const picture=r.picture.bind(r);
   r.picture=m=>{at('picture');return picture(m);};
   new MutationObserver(()=>{if(current&&document.querySelector('#canvas').dataset.historyBusy==='false'&&!current.idle)at('idle')}).observe(document.querySelector('#canvas'),{attributes:true,attributeFilter:['data-history-busy']});
 }
