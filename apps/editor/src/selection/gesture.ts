import {paintSelectionBrush,type MaskData,type SelectionBrushPoint,type SelectionShape} from './mask';

type Point=Readonly<{x:number;y:number}>;

export function selectionSamples(event:PointerEvent):readonly PointerEvent[]{
  const samples=event.getCoalescedEvents?.();
  return samples?.length?samples:[event];
}

/** Keep the same document-space shape for the line, the shaded preview
 * and the committed mask, including a fitted ellipse on a rotated canvas. */
export function selectionDraft(kind:string|null,points:readonly Point[],fit:readonly Point[]|null):SelectionShape{
  if(kind!=='rectangle'&&kind!=='ellipse')return {type:kind==='polygon'?'polygon':'lasso',points};
  const corners=kind==='ellipse'&&fit?fit:points;
  const a=corners[0]!,b=corners.at(-1)!;
  return {type:kind,x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)};
}

export function selectionGuide(shape:SelectionShape,screen:(point:Point)=>Point){
  const o=screen({x:0,y:0}),u=screen({x:1,y:0}),v=screen({x:0,y:1});
  const transform='matrix('+[u.x-o.x,u.y-o.y,v.x-o.x,v.y-o.y,o.x,o.y].join(' ')+')';
  if('points' in shape){
    const d=shape.points.map((p,i)=>(i?'L ':'M ')+p.x+' '+p.y).join(' ')+(shape.type==='lasso'?' Z':'');
    return {transform,d};
  }
  const {x,y,width:w,height:h}=shape;
  const d=shape.type==='rectangle'
    ?['M',x,y,'h',w,'v',h,'h',-w,'Z'].join(' ')
    :['M',x,y+h/2,'a',w/2,h/2,0,1,0,w,0,'a',w/2,h/2,0,1,0,-w,0].join(' ');
  return {transform,d};
}

type Brush={points:SelectionBrushPoint[];size:number;opacity:number;hardness:number};

/** The panel appends points and creates a new array for each gesture.
 * Keep one reduced overlay and append only the new segments per frame. */
export class SelectionBrushDraft{
  private points:SelectionBrushPoint[]|null=null;
  private key='';
  private count=0;
  private result:MaskData|null=null;

  clear(){this.points=null;this.result=null;}
  render(width:number,height:number,k:number,{points,size,opacity,hardness}:Brush):MaskData{
    const key=[width,height,k,size,opacity,hardness].join('/');
    if(!this.result||this.points!==points||key!==this.key||points.length<this.count){
      this.result={width,height,alpha:new Uint8Array(width*height)};
      this.points=points;this.key=key;this.count=0;
    }
    if(this.count<points.length){
      const tail=points.slice(Math.max(0,this.count-1)).map(p=>({...p,x:p.x*k,y:p.y*k}));
      paintSelectionBrush(this.result,tail,{size:Math.max(1,size*k),opacity,hardness,mode:'add'},this.count?1:0);
      this.count=points.length;
    }
    return this.result;
  }
}
