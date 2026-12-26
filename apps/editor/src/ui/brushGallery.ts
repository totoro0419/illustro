declare const __BRUSH_INDEX__:string[],__BRUSH_SHEET__:string;
const slots=new Map((typeof __BRUSH_INDEX__==='undefined'?[]:__BRUSH_INDEX__).map((id,i)=>[id,i]));
const atlas=new Image();
if(slots.size) atlas.src=new URL(__BRUSH_SHEET__,document.baseURI).href;
export function preloadSample(canvas:HTMLCanvasElement,id:string,ready:()=>void,fallback:()=>void){
 const n=slots.get(id);
 if(n===undefined)return fallback();
 const draw=()=>{
  if(!atlas.naturalWidth)return fallback();
  const ctx=canvas.getContext('2d');
  if(!ctx)return fallback();
  ctx.drawImage(atlas,n%10*232,Math.floor(n/10)*72,232,72,0,0,canvas.width,canvas.height);
  ready();
 };
 if(atlas.complete)draw();else atlas.decode().then(draw,fallback);
}

// Reuse the precomputed 10-column sheet. A custom brush may have the same
// display name, so match IDs only and retain the generic glyph as fallback.
export function installPresetMark(){
 const mark=document.createElement('i');
 mark.className='preset-mark';mark.ariaHidden='true';mark.hidden=true;
 let current:string|undefined;
 const display=()=>{
   const slot=current&&slots.get(current);
   mark.hidden=typeof slot!=='number'||!atlas.naturalWidth;
   if(mark.hidden||typeof slot!=='number')return;
   const columns=10,rows=Math.ceil(slots.size/columns);
   mark.style.backgroundImage='url("'+atlas.src+'")';
   mark.style.backgroundSize=columns*100+'% '+rows*100+'%';
   mark.style.backgroundPosition=(slot%columns)*100/(columns-1)+'% '+Math.floor(slot/columns)*100/Math.max(1,rows-1)+'%';
 };
 if(slots.size&&!atlas.complete)atlas.addEventListener('load',display,{once:true});
 return (id?:string)=>{
   if(!mark.isConnected)document.getElementById('studioBrush')?.append(mark);
   if(id===current)return;
   current=id;display();
 };
}
