// One click at a time. Count only an accepted publication with actual pages
// after the styles RPC. The Python harness separately verifies alternating pixels.
{
 const send=Worker.prototype.postMessage,seen=new WeakSet()
 let click=0,worker=null,version=0,swap=false
 window.layerSamples=[];window.layerSwaps=[]
 addEventListener('click',event=>{
  if(event.target.closest('#layerPageList .layer-visibility')){
   click=performance.now();worker=null;version=0
  }
 },true)
 Worker.prototype.postMessage=function(data,...rest){
  if(!seen.has(this)){
   seen.add(this)
   this.addEventListener('message',({data:m})=>{
    if(worker===this&&m.type==='picture'&&m.pages?.length){version=m.sequence;swap=!!m.pages[0].swap}
   })
  }
  if(click&&data?.method==='styles')worker=this
  if(worker===this&&version&&data?.method==='pictureAck'&&data.args.accepted&&data.args.sequence===version){
   window.layerSamples.push(performance.now()-click);window.layerSwaps.push(swap)
   click=0;worker=null;version=0
  }
  return send.call(this,data,...rest)
 }
}
