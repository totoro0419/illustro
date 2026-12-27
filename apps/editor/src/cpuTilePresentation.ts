import {TILE} from '@illustro/brush-rt';

const LIMIT=2048;

/**
 * Canvas2D antialiases both edges of a transformed drawImage. Two such edges
 * leave a translucent line even when the tile coordinates agree exactly.
 * Join neighbouring pixels in document space before any transformation.
 */
export class CpuTilePresentation{
  private readonly tiles=new Map<string,ImageData>();
  private sheet:HTMLCanvasElement|null=null;
  private lastSheet='';
  private changed=new Set<string>();

  update(key:string,image:ImageData){this.tiles.set(key,image);this.changed.add(key);}
  clear(){
    this.tiles.clear();this.changed.clear();this.lastSheet='';
    if(this.sheet)this.sheet.width=this.sheet.height=1;
    this.sheet=null;
  }

  draw(ctx:CanvasRenderingContext2D,width:number,height:number,radius:number,paper:number){
    if(!ctx.canvas.width||!ctx.canvas.height||!width||!height)return;
    const matrix=ctx.getTransform(),inverse=matrix.inverse();
    const left=-radius*width,top=-radius*height,right=width-left,bottom=height-top;
    const blank=()=>{
      if(!paper)return;
      ctx.fillStyle='#fff';ctx.globalAlpha=paper;
      ctx.fillRect(left,top,right-left,bottom-top);ctx.globalAlpha=1;
    };
    // No document-sized allocation on Home, on a fresh sheet or while
    // waiting for the GPU. An unpainted page is a single rectangle.
    if(!this.tiles.size){blank();return;}
    const sheet=this.sheet??=document.createElement('canvas');
    const source=sheet.getContext('2d',{willReadFrequently:true})!;
    const {a,b,c,d,e,f}=inverse;
    const bleed=Math.min(512,2+Math.ceil(2*Math.max(Math.abs(a)+Math.abs(c),Math.abs(b)+Math.abs(d))));
    let used=false;
    // Split large images in *screen* space. Integer clips meet exactly.
    // A source halo on both sides of each clip keeps bilinear taps valid.
    const draw=(x:number,y:number,w:number,h:number)=>{
      const cx=a*(x+w*.5)+c*(y+h*.5)+e,cy=b*(x+w*.5)+d*(y+h*.5)+f;
      const rx=(Math.abs(a)*(w-1)+Math.abs(c)*(h-1))*.5;
      const ry=(Math.abs(b)*(w-1)+Math.abs(d)*(h-1))*.5;
      const x0=Math.max(left,Math.floor(cx-rx)-bleed),x1=Math.min(right,Math.ceil(cx+rx)+bleed);
      const y0=Math.max(top,Math.floor(cy-ry)-bleed),y1=Math.min(bottom,Math.ceil(cy+ry)+bleed);
      const sw=x1-x0,sh=y1-y0;
      if(sw<=0||sh<=0)return;
      if(sw>LIMIT||sh>LIMIT){
        if(w>1&&(h===1||Math.max(Math.abs(a),Math.abs(b))*w>=Math.max(Math.abs(c),Math.abs(d))*h)){
          const half=w>>1;draw(x,y,half,h);draw(x+half,y,w-half,h);
        }else{
          const half=h>>1;draw(x,y,w,half);draw(x,y+half,w,h-half);
        }
        return;
      }
      ctx.save();
      if(w!==ctx.canvas.width||h!==ctx.canvas.height){
        ctx.resetTransform();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();ctx.setTransform(matrix);
      }
      const key=[x0,y0,x1,y1,paper].join(':');
      const reuse=key===this.lastSheet;
      let ready=reuse;
      for(let v=Math.floor(y0/height)*height;v<y1;v+=height){
        for(let u=Math.floor(x0/width)*width;u<x1;u+=width){
          const firstX=Math.max(0,Math.floor((x0-u)/TILE)*TILE);
          const firstY=Math.max(0,Math.floor((y0-v)/TILE)*TILE);
          for(let j=firstY;j<Math.min(height,y1-v);j+=TILE){
            for(let i=firstX;i<Math.min(width,x1-u);i+=TILE){
              const id=i/TILE+','+j/TILE;
              if(reuse&&!this.changed.has(id))continue;
              const tile=this.tiles.get(id);if(!tile)continue;
              if(!ready){
                // One reusable scratch, at most 16 MiB even for 8192² paper.
                if(sheet.width<sw)sheet.width=Math.ceil(sw/TILE)*TILE;
                if(sheet.height<sh)sheet.height=Math.ceil(sh/TILE)*TILE;
                source.clearRect(0,0,sw,sh);
                if(paper){
                  source.fillStyle='#fff';source.globalAlpha=paper;
                  source.fillRect(0,0,sw,sh);source.globalAlpha=1;
                }
                ready=true;
              }
              // The composite already contains the paper, including its alpha.
              source.putImageData(tile,u+i-x0,v+j-y0,0,0,Math.min(TILE,width-i),Math.min(TILE,height-j));
            }
          }
        }
      }
      if(ready){
        this.lastSheet=key;used=true;
        ctx.drawImage(sheet,0,0,sw,sh,x0,y0,sw,sh);
      }else blank();
      ctx.restore();
    };
    draw(0,0,ctx.canvas.width,ctx.canvas.height);
    if(!used)this.lastSheet='';
    this.changed.clear();
  }
}
