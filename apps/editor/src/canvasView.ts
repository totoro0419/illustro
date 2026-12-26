/** M08: view-only geometry. Coordinates remain in document pixels. */
export type Point=Readonly<{x:number;y:number}>;
export type ViewState=Readonly<{documentWidth:number;documentHeight:number;cssWidth:number;cssHeight:number;zoom:number;rotation:number;panX:number;panY:number;flipX:boolean;flipY:boolean;seamless:boolean;repeatRadius:number;reference:boolean}>;
export type SavedCanvasView=Pick<ViewState,'zoom'|'rotation'|'panX'|'panY'|'flipX'|'flipY'|'seamless'>&{repeatRadius?:number};

/** 0 preserves the unbounded view used by older documents. */
export function seamlessBounds(width:number,height:number,radius:number){
 return radius===0?null:{x:-radius*width,y:-radius*height,width:(2*radius+1)*width,height:(2*radius+1)*height};
}
export function parseSavedCanvasView(value:unknown):SavedCanvasView|null{
 if(!value||typeof value!=='object')return null;
 const v=value as Partial<SavedCanvasView>;
 const {zoom,rotation,panX,panY,flipX,flipY,seamless}=v;
 if(typeof zoom!=='number'||!Number.isFinite(zoom)||zoom<.001||zoom>64||
    typeof rotation!=='number'||!Number.isFinite(rotation)||
    typeof panX!=='number'||!Number.isFinite(panX)||typeof panY!=='number'||!Number.isFinite(panY)||
    typeof flipX!=='boolean'||typeof flipY!=='boolean'||typeof seamless!=='boolean')return null;
 const radius=v.repeatRadius;
 if(radius!==undefined&&(!Number.isInteger(radius)||radius<0||radius>4))return null;
 return {zoom,rotation,panX,panY,flipX,flipY,seamless,...(radius===undefined?{}:{repeatRadius:radius})};
}
export class CanvasView {
 readonly documentWidth:number;readonly documentHeight:number;
 cssWidth=1;cssHeight=1;zoom=1;rotation=0;panX=0;panY=0;flipX=false;flipY=false;seamless=false;repeatRadius=0;reference=false;
 private fitted=false;
 constructor(width:number,height:number,private readonly fitRatio=1){if(!(width>0&&height>0)||!(fitRatio>0&&fitRatio<=1))throw new Error('Invalid canvas size');this.documentWidth=width;this.documentHeight=height;}
 get state():ViewState{return {documentWidth:this.documentWidth,documentHeight:this.documentHeight,cssWidth:this.cssWidth,cssHeight:this.cssHeight,zoom:this.zoom,rotation:this.rotation,panX:this.panX,panY:this.panY,flipX:this.flipX,flipY:this.flipY,seamless:this.seamless,repeatRadius:this.repeatRadius,reference:this.reference};}
 restore(state:SavedCanvasView){
  delete this.dockFit;
  this.zoom=state.zoom;this.rotation=state.rotation;this.panX=state.panX;this.panY=state.panY;
  this.flipX=state.flipX;this.flipY=state.flipY;this.seamless=state.seamless;this.repeatRadius=state.repeatRadius??0;this.fitted=true;
 }
 resize(width:number,height:number){if(!(width>0&&height>0))return;this.cssWidth=width;this.cssHeight=height;if(!this.fitted){this.fit();this.fitted=true;}}
 private dockFit?:{x:number;y:number;zoom:number;rotation:number};
 private showsWholePage(){
   const dock=this.dockFit;
   return !this.seamless&&(
     Math.abs(this.zoom-this.fitScale())<1e-6&&Math.hypot(this.panX,this.panY)<1||
     !!dock&&dock.x===this.panX&&dock.y===this.panY&&dock.zoom===this.zoom&&dock.rotation===this.rotation);
 }
 // A dock slides the viewport under the page. This offset is not a user
 // zoom or pan. Remember it only until the view is explicitly changed.
 resizeForDock(width:number,height:number,dx:number,dy:number){
   const fitted=this.showsWholePage();
   this.pan(dx,dy);this.resize(width,height);
   if(fitted)this.dockFit={x:this.panX,y:this.panY,zoom:this.zoom,rotation:this.rotation};
   else delete this.dockFit;
 }
 private fitScale(){
   const c=Math.abs(Math.cos(this.rotation)),s=Math.abs(Math.sin(this.rotation));
   const w=this.documentWidth*c+this.documentHeight*s,h=this.documentWidth*s+this.documentHeight*c;
   return Math.max(0.001,Math.min(this.cssWidth/w,this.cssHeight/h)*this.fitRatio);
 }
 fit(){this.zoom=this.fitScale();this.panX=0;this.panY=0;}
 // A screen resize can move the old finger anchor completely off screen.
 // Keep fitted paper fitted. When editing a detail, preserve the document
 // point at the middle of the viewport, including rotation and flips.
 reflow(width:number,height:number){
   if(!(width>0&&height>0))return;
   const fit=this.showsWholePage();
   delete this.dockFit;
   this.resize(width,height);
   if(fit)this.fit();
 }
 screen(point:Point):Point{let x=(point.x-this.documentWidth/2)*(this.flipX?-1:1),y=(point.y-this.documentHeight/2)*(this.flipY?-1:1);const c=Math.cos(this.rotation),s=Math.sin(this.rotation);return {x:this.cssWidth/2+this.panX+(x*c-y*s)*this.zoom,y:this.cssHeight/2+this.panY+(x*s+y*c)*this.zoom};}
 document(point:Point):Point{const x=(point.x-this.cssWidth/2-this.panX)/this.zoom,y=(point.y-this.cssHeight/2-this.panY)/this.zoom,c=Math.cos(this.rotation),s=Math.sin(this.rotation);return {x:this.documentWidth/2+(x*c+y*s)*(this.flipX?-1:1),y:this.documentHeight/2+(-x*s+y*c)*(this.flipY?-1:1)};}
 pan(dx:number,dy:number){if(!Number.isFinite(dx+dy))return;this.panX+=dx;this.panY+=dy;}
 private anchor(point:Point,desired:Point){const actual=this.screen(point);this.pan(desired.x-actual.x,desired.y-actual.y);}
 zoomAt(factor:number,center:Point){if(!Number.isFinite(factor)||factor<=0)return;const d=this.document(center);this.zoom=Math.max(0.01,Math.min(64,this.zoom*factor));this.anchor(d,center);}
 rotateAt(delta:number,center:Point){if(!Number.isFinite(delta))return;const d=this.document(center);this.rotation=(this.rotation+delta)%(2*Math.PI);this.anchor(d,center);}
 setZoom(zoom:number,center:Point={x:this.cssWidth/2,y:this.cssHeight/2}){if(zoom>0&&Number.isFinite(zoom))this.zoomAt(zoom/this.zoom,center);}
 setRotation(angle:number){if(!Number.isFinite(angle))return;const center={x:this.cssWidth/2,y:this.cssHeight/2},d=this.document(center);this.rotation=angle;this.anchor(d,center);}
 toggleFlip(axis:'x'|'y'){if(axis==='x')this.flipX=!this.flipX;else this.flipY=!this.flipY;}
 /** Packing shared by WebGPU and WebGL2: three aligned vec4 values. */
 uniform(backingWidth:number,backingHeight:number):Float32Array{const pxPerDoc=this.zoom*Math.min(backingWidth/this.cssWidth,backingHeight/this.cssHeight),nearest=this.zoom>=4||(pxPerDoc>=1&&Math.abs(pxPerDoc-Math.round(pxPerDoc))<1e-6&&Math.abs(Math.sin(this.rotation*2))<1e-6);return new Float32Array([backingWidth,backingHeight,this.cssWidth,this.cssHeight,this.documentWidth,this.documentHeight,this.zoom,this.rotation,this.panX,this.panY,this.flipX?-1:1,this.flipY?-1:1,this.seamless?1+this.repeatRadius:0,nearest?1:0,this.reference?1:0,0]);}
}
