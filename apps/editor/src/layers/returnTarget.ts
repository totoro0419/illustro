import {liveText} from '../ui/liveText';
import type {CoreDocument,LayerId} from '@illustro/core';
import {uiLocale} from '../ui/language';

type Pair={current:LayerId;previous?:LayerId};

// The drawing target still belongs to the controller. Keep only IDs and
// resolve them against the live work on every display and every activation.
export class ReturnTarget{
 private doc:CoreDocument|null=null;
 private pair:Pair|null=null;
 update(doc:CoreDocument,id:LayerId){
   if(this.doc!==doc||!this.pair){this.doc=doc;this.pair={current:id};}
   if(this.pair.current!==id)this.pair={current:id,previous:this.pair.current};
   const previous=this.pair.previous;
   if(!previous||!doc.root.hasLayer(previous)){delete this.pair.previous;return;}
   const layer=doc.root.getLayer(previous);
   if(layer.implicitRaster||layer.baseColor==='white')return;
   return layer;
 }
}
export function installReturnTarget(
 read:()=>{doc:CoreDocument;id:LayerId;batch:boolean}|null,
 choose:(id:LayerId)=>void,
){
 const b=document.createElement('button'),name=document.createElement('span'),pair=new ReturnTarget();
 b.type='button';b.id='previousLayer';b.hidden=true;
 b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8 9-5 9 5-9 5zM3 13l9 5 4-2M18 12l3 3-3 3"/></svg>';
 b.append(name);
 // This control never moves into the phone sheet with the layer list.
 document.getElementById('viewActionsOpen')?.before(b);
 const refresh=()=>{
   const state=read(),layer=state&&pair.update(state.doc,state.id);
   const hidden=!layer||!!state?.batch;
   if(b.hidden!==hidden)b.hidden=hidden;
   if(layer&&state&&!state.batch){
     liveText(name,layer.name);
     const label=(uiLocale()==='en-US'?'Return to layer ':'直前のレイヤーに戻る　')+layer.name;
     if(b.title!==label)b.title=b.ariaLabel=label;
     if(b.dataset.layerTarget!==layer.id)b.dataset.layerTarget=layer.id;
   }else delete b.dataset.layerTarget;
   return layer;
 };
 b.onclick=()=>{
   const expected=b.dataset.layerTarget,layer=refresh();
   if(layer&&layer.id===expected&&!b.hidden)choose(layer.id);
 };
 window.addEventListener('illustro:language-change',refresh);
 refresh();
 return refresh;
}
