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
