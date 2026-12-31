import {TILE} from '@illustro/brush-rt';
import {compositeArtworkRegion,type FrozenExport} from './export/basicExport';
import {readGpuTiles,type TileReadRequest} from './gpuReadback';

type Layers=FrozenExport['layers'];
type Layer=Layers[number];
type Group={x:number;y:number;element:HTMLCanvasElement;flat?:string;paintSerial?:number};
type BitmapTile={surfaceKey:string;key:string;x:number;y:number;pixels?:Uint8Array};
type DrawingSnapshot={
  sentStyles?:readonly {surfaceKey:string;visible:boolean;opacity:number;white?:boolean;
    clipKey?:string;isolation?:readonly string[];mask?:Layer['mask'];blend?:Layer['blend']}[];
  paperConfirmed?:boolean;documentVersion?:number;needsFrame?:boolean;inflight?:boolean;documentPresentation?:{tiles:Map<string,Group>};
  mirror?:unknown;errors?:readonly unknown[];pendingCoverage?:Map<unknown,unknown>;layers?:Map<unknown,unknown>;
  backend:{tiles:Map<string,BitmapTile>;presentationHeld?:boolean};
};
const GROUP=512;
const pause=()=>new Promise<void>(resolve=>setTimeout(resolve,0));

/** The settled document groups are independent of zoom, pan, guides and the visible
 * viewport. A solo view, a partially installed picture or temporary layer style
 * must never become the gallery image. In those cases read the actual layer tiles. */
function confirmedGroups(host:DrawingSnapshot,layers:Layers,width:number,height:number){
  const groups=host.documentPresentation?.tiles,styles=host.sentStyles;
  if(!host.paperConfirmed||!groups?.size||styles?.length!==layers.length||
    host.needsFrame||host.inflight||host.backend.presentationHeld||
    host.mirror||host.errors?.length||host.pendingCoverage?.size||host.layers?.size)return;
  for(const [i,layer] of layers.entries()){
    const style=styles[i]!;
    if(style.surfaceKey!==layer.surfaceId||style.visible!==layer.visible||style.opacity!==layer.opacity||
      !!style.white!==!!layer.baseColor||style.clipKey!==layer.clipSurfaceId||style.mask!==layer.mask||
      style.blend!==layer.blend||style.isolation?.length!==layer.isolation?.length||
      style.isolation?.some((group,index)=>group!==layer.isolation?.[index]))return;
  }
  for(const [key,{x,y,element}] of groups){
    if(x<0||y<0||x%GROUP||y%GROUP||key!==x+','+y||
      element.width!==Math.min(GROUP,width-x)||element.height!==Math.min(GROUP,height-y))return;
  }
  const visible=new Set(layers.filter(l=>l.visible&&l.opacity>0).map(l=>l.surfaceId));
  for(const tile of host.backend.tiles.values()){
    if(visible.has(tile.surfaceKey)&&!groups.has((tile.x-tile.x%GROUP)+','+(tile.y-tile.y%GROUP)))return;
  }
  return groups;
}

type Sheet=OffscreenCanvas|HTMLCanvasElement;
function sheet(width:number,height:number){
  const canvas:Sheet=typeof OffscreenCanvas==='function'?new OffscreenCanvas(width,height):
    Object.assign(document.createElement('canvas'),{width,height});
  const context=canvas.getContext('2d');
  if(!context)throw Error('Thumbnail surface unavailable');
  return {canvas,context};
}
type Target=ReturnType<typeof sheet>;

// Keep a single small sheet between nearby edits. Weak keys do not retain the
// full-sized display canvases from previous strokes or a discarded Undo stack.
type Retained={output:Target;width:number;height:number;white:boolean;marks:WeakMap<Group,number>;keys:Set<string>};
const retained=new WeakMap<object,Retained>();
function takeSheet(host:object,groups:Map<string,Group>|undefined,width:number,height:number,white:boolean){
  const item=retained.get(host);
  if(!item)return;
  retained.delete(host);
  if(groups&&item.width===width&&item.height===height&&item.white===white&&
    !item.output.context.isContextLost?.()&&[...item.keys].every(k=>groups.has(k)))return item;
  item.output.canvas.width=item.output.canvas.height=1;
}


/** Repeated 2:1 filtering retains fine lines even on devices that only offer
 * bilinear drawImage. The integer grid is shared by every group and every
 * tile. A fractional destination edge would erase or double-paint seams. */
export async function captureWorkImage(renderer:object,layers:Layers,width:number,height:number,valid:()=>boolean):Promise<Blob>{
  const host=renderer as DrawingSnapshot;
  const check=()=>{if(!valid())throw Error('Thumbnail became stale');};
  check();
  const paper=layers.find(l=>l.visible&&l.opacity>0&&l.baseColor);
  const full=paper&&(paper.opacity!==1||paper.mask||paper.blend||paper.clipSurfaceId||
    paper.isolation||layers.some(l=>l.visible&&(l.blend?.gradientMap||l.blend?.adjustment)));
  const groups=full?undefined:confirmedGroups(host,layers,width,height),version=host.documentVersion;
  let factor=1;
  while(Math.max(width,height)>factor*1024)factor*=2;
  const white=!!paper&&!full,prior=takeSheet(host,groups,width,height,white);
  const output=prior?.output??sheet(Math.ceil(width/factor),Math.ceil(height/factor)),{context,canvas}=output;
  const marks=new WeakMap<Group,number>();
  let keep=false;
  const levels:Target[]=[];
  let block:Target|undefined;
  if(white&&!prior){context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);}
  const draw=(source:Sheet,x:number,y:number,w:number,h:number)=>{
    for(let step=2;step<=factor;step*=2){
      const nextWidth=Math.ceil(w/2),nextHeight=Math.ceil(h/2),final=step===factor;
      const target=final?output:levels[step]??=sheet((groups?GROUP:TILE)/step,(groups?GROUP:TILE)/step);
      if(!final)target.context.clearRect(0,0,nextWidth,nextHeight);
      target.context.drawImage(source,0,0,w,h,final?x/factor:0,final?y/factor:0,nextWidth,nextHeight);
      w=nextWidth;h=nextHeight;source=target.canvas;
    }
    if(factor===1)context.drawImage(source,0,0,w,h,x,y,w,h);
  };
  let start=performance.now();
  try{
    if(groups){
      for(const group of groups.values()){
        const {element,x,y,flat}=group,serial=group.paintSerial??0;
        marks.set(group,serial);
        if(prior?.marks.get(group)===serial)continue;
        if(performance.now()-start>=4){await pause();start=performance.now();}
        check();
        if(!host.paperConfirmed||version!==host.documentVersion)throw Error('Document groups changed');
        if(prior){
          const w=Math.ceil(element.width/factor),h=Math.ceil(element.height/factor);
          context.clearRect(x/factor,y/factor,w,h);
          if(white){context.fillStyle='#fff';context.fillRect(x/factor,y/factor,w,h);}
        }
        if(flat){
          context.fillStyle=flat;
          context.fillRect(x/factor,y/factor,Math.ceil(element.width/factor),Math.ceil(element.height/factor));
        }else draw(element,x,y,element.width,element.height);
      }
    }else{
      block=sheet(TILE,TILE);
      const tile=block;
      await compositeTiles(host,layers,width,height,!!full,valid,(x,y,pixels)=>{
        tile.context.putImageData(new ImageData(pixels,TILE,TILE),0,0);
        draw(tile.canvas,x,y,Math.min(TILE,width-x),Math.min(TILE,height-y));
      });
    }
    check();
    if([output,block,...levels].some(t=>t?.context.isContextLost?.()))throw Error('Thumbnail surface lost');
    const blob=await ('convertToBlob' in canvas?canvas.convertToBlob({type:'image/png'}):
      new Promise<Blob>((resolve,reject)=>canvas.toBlob(data=>data?resolve(data):reject(Error('PNG unavailable')),'image/png')));
    check();
    if(!blob.size||blob.type!=='image/png')throw Error('Thumbnail encoding failed');
    if(groups&&groups.size>1&&factor>1&&version===host.documentVersion&&host.paperConfirmed){
      keep=true;
      retained.set(host,{output,width,height,white,marks,keys:new Set(groups.keys())});
    }
    return blob;
  }finally{
    for(const target of [keep?undefined:output,block,...levels])if(target)target.canvas.width=target.canvas.height=1;
  }
}

/** CPU recovery images already have straight RGBA. A remote renderer without
 * a confirmed picture needs at most 16 tiles per optional transfer. Compose
 * before downsampling so clipping, masks and group edges remain correct. */
async function compositeTiles(host:DrawingSnapshot,layers:Layers,width:number,height:number,full:boolean,
  valid:()=>boolean,draw:(x:number,y:number,pixels:Uint8ClampedArray<ArrayBuffer>)=>void){
  const visible=new Set(layers.filter(l=>l.visible&&l.opacity>0&&!l.baseColor).map(l=>l.surfaceId));
  const regions=new Map<string,BitmapTile[]>();
  for(const tile of host.backend.tiles.values()){
    if(!visible.has(tile.surfaceKey))continue;
    let list=regions.get(tile.key);
    if(!list)regions.set(tile.key,list=[]);
    list.push(tile);
  }
  if(full)for(let y=0;y<height;y+=TILE)for(let x=0;x<width;x+=TILE){
    const key=x/TILE+','+y/TILE;
    if(!regions.has(key))regions.set(key,[]);
  }
  const tables=new Map<object,Uint8Array>(),blank=new Uint8Array(TILE*TILE*4);
  const pending:TileReadRequest[]=[];
  for(const [key,list] of regions)for(const tile of list)
    if(!tile.pixels)pending.push({surfaceId:tile.surfaceKey,key});
  let offset=0,ready:Awaited<ReturnType<typeof readGpuTiles>>=[],start=performance.now();
  for(const [key,list] of regions){
    if(performance.now()-start>=4){await pause();start=performance.now();}
    if(!valid())throw Error('Thumbnail became stale');
    const [tx=0,ty=0]=key.split(',').map(Number),x=tx*TILE,y=ty*TILE;
    const sources=new Map<string,Uint8Array>();
    for(const tile of list){
      let pixels=tile.pixels;
      if(!pixels){
        if(!ready.length){
          ready=await readGpuTiles(host.backend,pending.slice(offset,offset+16),valid,true);
          offset+=ready.length;
        }
        pixels=ready.shift()!.pixels;
      }
      sources.set(tile.surfaceKey,pixels);
    }
    const pixels=await compositeArtworkRegion(layers,{x,y,width:TILE,height:TILE},
      async id=>sources.get(id)??blank,undefined,tables);
    if(!pixels)throw Error('Missing gallery pixels');
    draw(x,y,pixels);
  }
}
