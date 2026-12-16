// Record input to first delivered overlay, acknowledged group and rAF
// spacing during navigation, independently of Playwright click timing.
{
 const send=Worker.prototype.postMessage,seen=new WeakSet()
 let down=0,up=0,sequence=0,first=false
 window.penSamples=[]
 addEventListener('pointerdown',e=>{
  if(e.clientX>310&&e.clientX<760&&e.clientY>240){
   down=performance.now();up=0;first=false;sequence=0
  }
 },true)
 addEventListener('pointerup',()=>{up=performance.now()},true)
 Worker.prototype.postMessage=function(m,...rest){
  if(!seen.has(this)){
   seen.add(this)
   this.addEventListener('message',({data:d})=>{
    if(!down||d?.type!=='picture')return
    if(!first&&d.layers?.length){first=true;penSamples.push(['overlay',performance.now()-down])}
    if(d.pages?.length&&up)sequence=d.sequence
   })
  }
  if(sequence&&m?.method==='pictureAck'&&m.args.accepted&&m.args.sequence===sequence){
   penSamples.push(['install',performance.now()-up]);sequence=0;down=0
  }
  return send.call(this,m,...rest)
 }
}
