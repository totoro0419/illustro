// A move can start while its source is still being read. Only endpoints
// matter between contact changes. Keep every press/release and the latest
// position of each finger before each rebase, never an ink sample stream.
export class HandlePress {
  private active=new Set<number>();
  private resolved!:(ok:boolean)=>void;
  readonly settled=new Promise<boolean>(resolve=>{this.resolved=resolve;});
  get touching(){return this.active.size>0;}
  get pending(){return this.events.length>0;}
  get released(){return !this.active.size&&this.events.some(e=>e.type==='pointerup');}
  private get boundary(){
    let fingers=0,last=0;
    for(let i=0;i<this.events.length;i++){
      const event=this.events[i]!;
      if(event.type==='pointerdown')fingers++;
      else if(event.type==='pointerup'){
        fingers--;
        if(!fingers)last=i+1;
      }
    }
    return last;
  }
  get completed(){return this.boundary>0;}
  // A save belongs after all releases so far but before the gesture still
  // in progress. Never split a pinch at the first finger's release.
  transferContact(to:HandlePress){
    if(!this.touching)return;
    to.events=this.events.splice(this.boundary);
    to.active=this.active;this.active=new Set();
    to.moves=this.moves;this.moves=new Map();
  }
  finish(ok:boolean){this.resolved(ok);}
  private moves=new Map<number,PointerEvent>();
  private events:PointerEvent[]=[];
  constructor(readonly valid:()=>boolean){}
  private flush(){
    for(const event of this.moves.values())this.events.push(event);
    this.moves.clear();
  }
  down(e:PointerEvent){
    if(!this.valid()||this.active.has(e.pointerId))return false;
    if(this.active.size>=2||this.events.length>=128)return false;
    this.flush();this.active.add(e.pointerId);this.events.push(e);
    return true;
  }
  move(e:PointerEvent){
    if(!this.active.has(e.pointerId))return false;
    this.moves.set(e.pointerId,e);return true;
  }
  up(e:PointerEvent){
    if(!this.active.delete(e.pointerId))return false;
    this.flush();this.events.push(e);return true;
  }
  cancel(id?:number){
    if(id!==undefined&&!this.active.has(id))return false;
    // Discard only the interrupted gesture. Earlier releases are final.
    while(this.events.length&&this.active.size){
      const e=this.events.pop()!;
      if(e.type==='pointerup')this.active.add(e.pointerId);
      else if(e.type==='pointerdown')this.active.delete(e.pointerId);
    }
    this.moves.clear();
    return true;
  }
  // Take a whole gesture, never half of a pinch. Later contacts still
  // belong to this queue until the surface is ready to receive them.
  takeGesture(){
    if(!this.valid())return [];
    let fingers=0;
    for(let i=0;i<this.events.length;i++){
      const type=this.events[i]!.type;
      if(type==='pointerdown')fingers++;
      else if(type==='pointerup'){
        fingers--;
        if(!fingers)return this.events.splice(0,i+1);
      }
    }
    // An incomplete final gesture passes to live input synchronously.
    return this.take();
  }
  take(){
    this.flush();
    const events=this.events;
    this.events=[];this.active.clear();
    return this.valid()?events:[];
  }
}
