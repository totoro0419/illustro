// Storage remains strictly serial. Only an optional render checkpoint can
// hand control to a contiguous front run of journal writes between complete
// batches. No other request (including open, flush and export) can pass.
export class StorageQueue<T extends {type:string}>{
 private waiting:T[]=[];
 private running=false;
 private wake:(()=>void)|undefined;
 private quietUntil=0;
 private allowance=0;

 constructor(private dispatch:(message:T)=>Promise<void>){}

 post(message:T){
  if(message.type==='projection-input'){
   this.quietUntil=performance.now()+96;
   return;
  }
  this.waiting.push(message);
  this.wake?.();
  if(!this.running)void this.drain();
 }

 private async drain(){
  this.running=true;
  try{
   while(this.waiting.length){
    const next=this.waiting.shift()!;
    if(next.type==='store-projection-delta')this.allowance=400;
    await this.dispatch(next);
   }
  }finally{this.running=false;}
 }

 // A burst cannot postpone recovery data indefinitely. New storage
 // requests interrupt the quiet period immediately, even in a hidden tab.
 readonly checkpointBreak=async()=>{
  while(!this.waiting.length&&this.allowance>0){
   const ms=Math.min(this.allowance,Math.ceil(this.quietUntil-performance.now()));
   if(ms<=0)break;
   this.allowance-=ms;
   await new Promise<void>(resolve=>{
    const resume=()=>{this.wake=undefined;clearTimeout(timer);resolve();};
    const timer=setTimeout(resume,ms);
    this.wake=resume;
   });
  }
  // Process only the prefix already queued at this boundary. A sustained
  // stream of edits still allows the next four tiles to make progress.
  const count=this.waiting.length;
  for(let i=0;i<count;i++){
   const next=this.waiting[0]!;
   if(next.type!=='protect'&&next.type!=='set-head')break;
   this.waiting.shift();
   await this.dispatch(next);
  }
 };
}
