// Aggregate synchronous API costs separately from asynchronous worker latency.
window.costs={}
performance.mark('illustro-profile')
new PerformanceObserver(list=>{
 for(const m of list.getEntries())if(m.name.startsWith('fill-'))add(m.name,m.duration)
}).observe({entryTypes:['measure']})
const add=(key,elapsed)=>{
 const row=costs[key]??={count:0,ms:0}
 row.count++;row.ms+=Math.round(elapsed*10)/10
}
function wrap(proto,name){
 const original=proto[name]
 proto[name]=function(...args){
  const start=performance.now()
  const result=original.apply(this,args)
  add(name,performance.now()-start)
  return result
 }
}
for(const key of ['readPixels','texSubImage2D','texImage2D','drawArrays','finish','getBufferSubData'])wrap(WebGL2RenderingContext.prototype,key)
for(const key of ['put','add'])wrap(IDBObjectStore.prototype,key)
wrap(window,'structuredClone')
const send=Worker.prototype.postMessage
Worker.prototype.postMessage=function(data,...rest){
 const key=data?.method||data?.type||data?.kind||Object.keys(data||{}).slice(0,2).join(',')
 const t=performance.now()
 if(data?.method&&data.request)this.addEventListener('message',function reply(e){if(e.data.request===data.request){add('rpc '+key,performance.now()-t);this.removeEventListener('message',reply)}})
 else if(!data?.method&&key!=='live-end')this.addEventListener('message',e=>{
  add('worker '+key,performance.now()-t)
  if(key==='prepare-lines')add('index',e.data.ms);if(key==='fill')for(const [name,ms] of Object.entries(e.data?.timings||{}))add('fill '+name,ms)
 },{once:true})
 const value=send.call(this,data,...rest)
 add('send '+key,performance.now()-t)
 return value
}
for(const type of ['pointerdown','pointerup'])addEventListener(type,()=>{window[type]=performance.now()},true)
new MutationObserver(()=>{
 if(window.pointerup)add('revision since pointerup',performance.now()-window.pointerup)
}).observe(document,{subtree:true,attributes:true,attributeFilter:['data-revision-id']})
// A picture delivered to the presentation host is observable, panel scanout isn't.
const observeWorker = Worker.prototype.postMessage, seen = new WeakSet()
Worker.prototype.postMessage=function(data,...rest){
 if(!seen.has(this)){
  seen.add(this)
  this.addEventListener('message',({data})=>{
   if(data?.type==='document'&&data.prepared)add('preparedStamp',1)
   if(data?.type==='picture'&&data.pages?.length&&window.pointerup){
    if(data.pages[0].swap)add('displaySwap',1)
    const end=window.pointerup,begin=window.pointerdown
    add('pictureUp',performance.now()-end)
    add('pictureDown',performance.now()-begin)
    requestAnimationFrame(()=>requestAnimationFrame(()=>add('twoFramesUp',performance.now()-end)))
   }
  })
 }
 return observeWorker.call(this,data,...rest)
}
// Count one acknowledged document install per operation. Keep unrelated
// thumbnail, stroke and warmup work out of the pointer-to-display interval.
for(const name of ['undo','redo']){
 let start=0
 addEventListener('click',event=>{
  if(event.target.closest?.('#'+name))start=performance.now()
 },true)
 new MutationObserver(()=>{
  if(start&&document.getElementById(name)?.getAttribute('aria-busy')==='false'){
   add('historyReady',performance.now()-start);start=0
  }
 }).observe(document,{subtree:true,attributes:true,attributeFilter:['aria-busy']})
}
let restoreAt=0,down=0,up=0
const recordPost=Worker.prototype.postMessage
Worker.prototype.postMessage=function(data,...rest){
 if(data?.method==='restore'&&data.args?.patch){
  restoreAt=performance.now();down=window.pointerdown;up=window.pointerup
  this.addEventListener('message',function restored(e){
   if(e.data.request!==data.request)return
   this.removeEventListener('message',restored)
   const info=e.data.result?.performance?.publication
   if(info?.edgeHits!==undefined)add('cumulativeEdgeHits',info.edgeHits)
   if(info?.residentTransfersSkipped!==undefined)add("cumulativeSkipped",info.residentTransfersSkipped)
  })
  add('patchSentUp',restoreAt-up)
  add('patchTiles',data.args.patch.tiles.length)
 }
 if(data?.method==='tiles'&&data.args===undefined&&data.pages?.[0]?.overlay)add('stampRuns',data.pages[0].overlay.runs.length/5)
 if(data?.method==='pictureAck'&&data.args?.accepted&&restoreAt){
  const time=performance.now()
  add('installedUp',time-up);add('installedDown',time-down)
  restoreAt=0
 }
 return recordPost.call(this,data,...rest)
}
new PerformanceObserver(list=>{
 for(const m of list.getEntries())if(m.name.startsWith('fill-visible-')){
  add(m.name+'Up',m.startTime-window.pointerup)
  add(m.name+'Down',m.startTime-window.pointerdown)
 }
}).observe({entryTypes:['mark']})
