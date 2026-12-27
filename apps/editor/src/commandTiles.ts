import {TILE,type StrokeRecord} from '@illustro/brush-rt';

/** Shared conservative footprint for planning readback and exact painting. */
export function commandTileBounds(command:StrokeRecord['commands'][number],width:number,height:number){
 const [x=0,y=0,size=0]=command,connected=(command[19]??0)>0;
 const ax=connected?(command[16]??x):x,ay=connected?(command[17]??y):y,extra=command[18]??0;
 if(![x,y,size,ax,ay,extra].every(Number.isFinite)||size<0||extra<0)return null;
 const radius=Math.max(size/2,extra)*(connected?1:Math.SQRT2)+2;
 if(!Number.isFinite(radius))return null;
 return {left:Math.max(0,Math.floor((Math.min(x,ax)-radius)/TILE)),
  top:Math.max(0,Math.floor((Math.min(y,ay)-radius)/TILE)),
  right:Math.min(Math.ceil(width/TILE),Math.ceil((Math.max(x,ax)+radius)/TILE)),
  bottom:Math.min(Math.ceil(height/TILE),Math.ceil((Math.max(y,ay)+radius)/TILE))};
}

// Maintain command order within each stroke. A large export can fall back
// to the original whole stroke instead of expanding an unbounded index.
export function indexStrokeCommands(record:StrokeRecord,width:number,height:number,budget?:{left:number}){
 const byTile=new Map<string,Array<StrokeRecord['commands'][number]>>();
 for(const command of record.commands){
  const bounds=commandTileBounds(command,width,height);
  if(!bounds)return null;
  const {left,top,right,bottom}=bounds;
  if(budget){
   const count=Math.max(0,right-left)*Math.max(0,bottom-top);
   if(count>budget.left)return null;
   budget.left-=count;
  }
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
   const key=x+','+y,list=byTile.get(key);
   if(list)list.push(command);else byTile.set(key,[command]);
  }
 }
 return byTile;
}
