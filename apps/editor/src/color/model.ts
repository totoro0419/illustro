/** M09 foreground color is workspace state, not an artwork transaction.
 * An explicitly separate artwork palette can also travel inside .illustro.
 */
import type {PortableSectionInput} from '../persistence/format';
export const DOCUMENT_PALETTE_SECTION='c04.artwork-palette';
export const DOCUMENT_PALETTE_TYPE='color.palette.artwork.v1';
const DOCUMENT_PALETTE_KEY='illustro.c04.artwork-palette.v1.';
export type RGB=Readonly<{r:number;g:number;b:number}>;
export type ColorSource=Readonly<{assetId?:string;boardItemId?:string;documentId?:string;name:string;origin:string}>;
function validColorSource(value:unknown):ColorSource|null{
 if(!value||typeof value!=='object')return null;
 const v=value as Record<string,unknown>;
 if(typeof v.name!=='string'||!v.name||typeof v.origin!=='string')return null;
 const ids:Partial<Record<'assetId'|'boardItemId'|'documentId',string>>={};
 for(const key of ['assetId','boardItemId','documentId'] as const){const id=v[key];if(typeof id==='string'&&id.length<=256)ids[key]=id;}
 return {...ids,name:v.name.slice(0,512),origin:v.origin.slice(0,6000)};
}
export type Triple=Readonly<{h:number;s:number;v:number}>;
export type PaletteSwatch={id:string;color:RGB;tags?:string[]};
export type Palette={id:string;name:string;folder?:string;swatches:PaletteSwatch[]};
export const clamp=(n:number,min=0,max=1)=>Math.min(max,Math.max(min,n));
export const validRGB=(o:unknown):o is RGB=>!!o&&typeof o==='object'&&['r','g','b'].every(k=>Number.isFinite((o as Record<string,unknown>)[k])&&Number((o as Record<string,unknown>)[k])>=0&&Number((o as Record<string,unknown>)[k])<=1);
export const rgb=(r:number,g:number,b:number):RGB=>({r:clamp(r),g:clamp(g),b:clamp(b)});
export const same=(a:RGB,b:RGB)=>Math.abs(a.r-b.r)<1/510&&Math.abs(a.g-b.g)<1/510&&Math.abs(a.b-b.b)<1/510;
export function rgbToHsv(c:RGB):Triple {
 const max=Math.max(c.r,c.g,c.b),min=Math.min(c.r,c.g,c.b),d=max-min;
 let h=0;if(d>0){if(max===c.r)h=((c.g-c.b)/d)%6;else if(max===c.g)h=(c.b-c.r)/d+2;else h=(c.r-c.g)/d+4;}
 return {h:(h*60+360)%360,s:max===0?0:d/max,v:max};
}
export function hsvToRgb(h:number,s:number,v:number):RGB {
 h=((h%360)+360)%360;s=clamp(s);v=clamp(v);
 const c=v*s,x=c*(1-Math.abs((h/60)%2-1)),m=v-c;
 const t=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];
 return rgb(t[0]!+m,t[1]!+m,t[2]!+m);
}
export function rgbToHsl(c:RGB):{h:number;s:number;l:number}{
 const max=Math.max(c.r,c.g,c.b),min=Math.min(c.r,c.g,c.b),d=max-min,l=(max+min)/2,h=rgbToHsv(c).h;
 return {h,s:d===0?0:d/(1-Math.abs(2*l-1)),l};
}
export function hslToRgb(h:number,s:number,l:number):RGB {
 s=clamp(s);l=clamp(l);const c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs(((((h%360)+360)%360)/60)%2-1)),m=l-c/2;
 const hue=((h%360)+360)%360,t=hue<60?[c,x,0]:hue<120?[x,c,0]:hue<180?[0,c,x]:hue<240?[0,x,c]:hue<300?[x,0,c]:[c,0,x];
 return rgb(t[0]!+m,t[1]!+m,t[2]!+m);
}
export const hex=(c:RGB)=>'#'+[c.r,c.g,c.b].map(x=>Math.round(clamp(x)*255).toString(16).padStart(2,'0')).join('').toUpperCase();
export function fromHex(text:string):RGB|null{
 const v=text.trim().replace(/^#/,'');if(!/^[0-9a-f]{6}$/i.test(v))return null;
 return rgb(parseInt(v.slice(0,2),16)/255,parseInt(v.slice(2,4),16)/255,parseInt(v.slice(4,6),16)/255);
}
const key='illustro.workspace.colors.m09.v1',MAX_HISTORY=24,MAX_PALETTES=32,MAX_SWATCHES=256;
const ident=()=>typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'?crypto.randomUUID():'sw-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const cleanName=(name:string)=>name.trim().slice(0,80);
export function parsePalette(text:string):Palette {
 if(text.length>262144)throw new Error('ファイルが大きすぎます（256KBまで）。');
 let data:unknown;try{data=JSON.parse(text);}catch{throw new Error('ファイルの形式を読み取れません。');}
 if(!data||typeof data!=='object')throw new Error('パレットが不正です。');
 const p=data as Record<string,unknown>;
 if(p.format!=='illustro-palette'||p.version!==1)throw new Error('対応していないパレット形式またはバージョンです。');
 if(typeof p.name!=='string'||!cleanName(p.name)||!Array.isArray(p.swatches)||p.swatches.length>MAX_SWATCHES)throw new Error('パレット名または色の数が不正です。');
 const ids=new Set<string>(),swatches:PaletteSwatch[]=[];
 const tags=(value:unknown):string[]=>Array.isArray(value)?value.filter((t):t is string=>typeof t==='string').map(t=>t.trim()).filter(Boolean).slice(0,12):[];
 for(const entry of p.swatches){
  if(!entry||typeof entry!=='object')throw new Error('色の情報が不正です。');
  const sw=entry as Record<string,unknown>,spec=sw.color as Record<string,unknown>|null;
  if(typeof sw.id!=='string'||sw.id.length<1||sw.id.length>100||ids.has(sw.id))throw new Error('色の識別番号が重複または不正です。');
  if(!spec||typeof spec!=='object'||spec.space!=='srgb'||!Array.isArray(spec.channels)||spec.channels.length!==3||!spec.channels.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1))throw new Error('使えない色データが含まれています。');
  ids.add(sw.id);swatches.push({id:sw.id,color:rgb(spec.channels[0],spec.channels[1],spec.channels[2]),tags:tags(sw.tags)});
 }
 return {id:ident(),name:cleanName(p.name),folder:typeof p.folder==='string'?cleanName(p.folder):'',swatches};
}
export function exportPalette(p:Palette):string{
 return JSON.stringify({format:'illustro-palette',version:1,name:p.name,folder:p.folder??'',swatches:p.swatches.map(s=>({id:s.id,tags:s.tags??[],color:{space:'srgb',channels:[s.color.r,s.color.g,s.color.b]}}))},null,2);
}
export class ForegroundColor {
 current:RGB=rgb(.12,.15,.2);previous:RGB=rgb(.12,.15,.2);background:RGB=rgb(1,1,1);opacity=1;history:RGB[]=[];
 private historySources:Record<string,ColorSource>={};
 sourceFor(c:RGB){return this.historySources[hex(c)]??null;}
 palettes:Palette[]=[{id:ident(),name:'マイパレット',swatches:[]}];paletteId=this.palettes[0]!.id;
 private documentPalette:Palette|null=null;
 private boundDocumentId:string|null=null;
 private readonly storageEnabled:boolean;
 /** Increments only when the palette list, swatches, or history change. */
 collectionsVersion=0;
 // A stroke changes the recent colors, never the editable palette.
 paletteVersion=0;
 private savedDocumentPalette=-1;
 private paletteChanged(){this.paletteVersion++;this.collectionsVersion++;}
 private origin:RGB|null=null;private listeners=new Set<()=>void>();
 constructor(storage=true){this.storageEnabled=storage;if(!storage)return;try{const stored=localStorage.getItem(key);if(!stored)return;const d=JSON.parse(stored) as Record<string,unknown>;
  if(d?.version!==1)return;if(validRGB(d.current))this.current=rgb(d.current.r,d.current.g,d.current.b);
  if(validRGB(d.previous))this.previous=rgb(d.previous.r,d.previous.g,d.previous.b);
  if(validRGB(d.background))this.background=rgb(d.background.r,d.background.g,d.background.b);
  if(typeof d.opacity==='number'&&Number.isFinite(d.opacity)&&d.opacity>=0&&d.opacity<=1)this.opacity=d.opacity;
  if(Array.isArray(d.history))this.history=d.history.filter(validRGB).slice(0,MAX_HISTORY);
  if(d.historySources&&typeof d.historySources==='object'){
   const sources=d.historySources as Record<string,unknown>;
   for(const c of this.history){const source=validColorSource(sources[hex(c)]);if(source)this.historySources[hex(c)]=source;}
  }
  if(Array.isArray(d.palettes)){const items=d.palettes.slice(0,MAX_PALETTES).map((p:unknown):Palette|null=>{const q=p as Palette;if(typeof q?.id!=='string'||typeof q.name!=='string'||!Array.isArray(q.swatches))return null;return {id:q.id,name:cleanName(q.name),folder:typeof q.folder==='string'?cleanName(q.folder):'',swatches:q.swatches.slice(0,MAX_SWATCHES).filter(s=>typeof s?.id==='string'&&validRGB(s.color)).map(s=>({...s,tags:Array.isArray(s.tags)?s.tags.filter((t):t is string=>typeof t==='string').slice(0,12):[]}))};}).filter((p):p is Palette=>p!==null&&!!p.name);if(items.length)this.palettes=items;}
  if(typeof d.paletteId==='string'&&this.palettes.some(p=>p.id===d.paletteId))this.paletteId=d.paletteId;
 }catch{/* Corrupt workspace preferences never prevent startup. */}}
 checkpoint(){
   const {current,previous,background,opacity,origin}=this,history=[...this.history],historySources={...this.historySources};
   return ()=>{Object.assign(this,{current,previous,background,opacity,origin,history,historySources});this.collectionsVersion++;this.save();this.notify();};
 }
 get isEditing(){return this.origin!==null;}
 subscribe(f:()=>void){this.listeners.add(f);return ()=>this.listeners.delete(f);}
 private notify(){for(const f of this.listeners)f();}
 private save(){
  if(!this.storageEnabled)return;
  const globalPaletteId=this.palettes.some(p=>p.id===this.paletteId)?this.paletteId:this.palettes[0]!.id;
  try{localStorage.setItem(key,JSON.stringify({version:1,current:this.current,previous:this.previous,background:this.background,opacity:this.opacity,history:this.history,historySources:this.historySources,palettes:this.palettes,paletteId:globalPaletteId}));}
  catch{/* Workspace colors remain usable even when storage is unavailable. */}
  if(this.documentPalette&&this.boundDocumentId&&this.savedDocumentPalette!==this.paletteVersion){
    try{localStorage.setItem(DOCUMENT_PALETTE_KEY+this.boundDocumentId,exportPalette(this.documentPalette));this.savedDocumentPalette=this.paletteVersion;}
    catch{/* The native-file save embeds the artwork palette independently. */}
  }
 }
 /** Bind a work's private palette; never merge it into another work's personal palettes. */
 bindDocumentPalette(documentId:string,section:PortableSectionInput|null=null):void{
  if(typeof documentId!=='string'||!documentId||documentId.length>160)
    throw new Error('作品の識別番号が正しくありません。');
  this.boundDocumentId=documentId;
  this.documentPalette={id:'document:'+documentId,name:'作品のパレット',swatches:[]};
  this.paletteId=this.documentPalette.id;
  this.paletteChanged();
  let payload:string|null=null;
  if(section){
    if(section.id!==DOCUMENT_PALETTE_SECTION||section.type!==DOCUMENT_PALETTE_TYPE||
      section.required||section.bytes.byteLength>262144)throw new Error('作品の色一覧を確認できませんでした。');
    payload=new TextDecoder('utf-8',{fatal:true}).decode(section.bytes);
  }else if(this.storageEnabled){
    try{payload=localStorage.getItem(DOCUMENT_PALETTE_KEY+documentId);}catch{}
  }
  if(payload){
    // A damaged device-only backup must never prevent a verified artwork
    // from opening. Embedded file corruption is still reported to the caller.
    try{
      const parsed=parsePalette(payload);
      this.documentPalette={...parsed,id:'document:'+documentId};
    }catch(error){if(section)throw error;}
  }
  this.notify();
 }
 get availablePalettes():readonly Palette[]{
  return this.documentPalette?[...this.palettes,this.documentPalette]:this.palettes;
 }
 exportDocumentPaletteSection():PortableSectionInput|null{
  if(!this.documentPalette||!this.boundDocumentId)return null;
  return {id:DOCUMENT_PALETTE_SECTION,type:DOCUMENT_PALETTE_TYPE,required:false,
    bytes:new TextEncoder().encode(exportPalette(this.documentPalette))};
 }

 begin(){if(!this.origin)this.origin=this.current;}
 preview(c:RGB){if(!validRGB(c))return;this.current=rgb(c.r,c.g,c.b);this.notify();}
 commit(c?:RGB,source?:ColorSource|null){if(c)this.preview(c);const prior=this.origin??this.current;this.origin=null;
  const changed=!same(prior,this.current),stored=source?validColorSource(source):null;
  if(changed)this.previous=prior;
  this.chosenSource=stored?{color:hex(this.current),source:stored}:null;
  this.save();this.notify();
 }
 private chosenSource:{color:string;source:ColorSource}|null=null;
 used(c:RGB){
   const key=hex(c),source=this.chosenSource?.color===key?this.chosenSource.source:this.sourceFor(c);
   if(this.history.length&&same(c,this.history[0]!)&&source===this.sourceFor(c))return;
   this.history=[c,...this.history.filter(x=>!same(x,c))].slice(0,MAX_HISTORY);
   const next:Record<string,ColorSource>={};
   if(source)next[key]=source;
   for(const color of this.history.slice(1)){const k=hex(color);if(this.historySources[k])next[k]=this.historySources[k]!;}
   this.historySources=next;this.collectionsVersion++;this.save();this.notify();
 }
 cancel(){if(this.origin){this.current=this.origin;this.origin=null;this.notify();}}
 choose(c:RGB,source:ColorSource|null=null){this.begin();this.preview(c);this.commit(undefined,source);}
 setBackground(c:RGB){if(!validRGB(c))return;this.background=rgb(c.r,c.g,c.b);this.save();this.notify();}
 setOpacity(value:number){if(!Number.isFinite(value)||value<0||value>1)throw new Error('色の不透明度は0〜100%で指定してください。');this.opacity=value;this.save();this.notify();}
 swapBackground(){
   const old=this.current,newForeground=this.background;
   this.background=old;this.choose(newForeground);this.save();this.notify();
 }
 clearHistory(){this.chosenSource=null;this.history=[];this.historySources={};this.collectionsVersion++;this.save();this.notify();}
 get palette(){return this.documentPalette?.id===this.paletteId?this.documentPalette:this.palettes.find(p=>p.id===this.paletteId)??this.palettes[0]!;}
 selectPalette(id:string){if(this.paletteId!==id&&this.availablePalettes.some(p=>p.id===id)){this.paletteId=id;this.paletteChanged();this.save();this.notify();}}
 createPalette(name:string){if(this.palettes.length>=MAX_PALETTES)throw new Error('パレットは32個までです。');const n=cleanName(name);if(!n)throw new Error('名前を入力してください。');const p={id:ident(),name:n,swatches:[]};this.palettes.push(p);this.paletteId=p.id;this.paletteChanged();this.save();this.notify();}
 renamePalette(name:string){const n=cleanName(name);if(!n)throw new Error('名前を入力してください。');this.palette.name=n;this.paletteChanged();this.save();this.notify();}
 setPaletteFolder(folder:string){this.palette.folder=cleanName(folder);this.paletteChanged();this.save();this.notify();}
 setSwatchTags(id:string,tags:readonly string[]){
   const item=this.palette.swatches.find(s=>s.id===id);if(!item)return;
   item.tags=[...new Set(tags.map(t=>t.trim().slice(0,32)).filter(Boolean))].slice(0,12);
   this.paletteChanged();this.save();this.notify();
 }
 addSwatch(){return this.addSwatches([this.current]);}
 addSwatches(colors:readonly RGB[]){
   const seen=new Set(this.palette.swatches.map(s=>hex(s.color)));
   colors=colors.filter(color=>{const key=hex(color);if(seen.has(key))return false;seen.add(key);return true;});
   if(!colors.length)return false;
   if(this.palette.swatches.length+colors.length>MAX_SWATCHES)throw new Error('1パレットは256色までです。');
   this.palette.swatches.push(...colors.map(color=>({id:ident(),color})));this.paletteChanged();this.save();this.notify();return true;
 }
 removeSwatch(id:string){const count=this.palette.swatches.length;this.palette.swatches=this.palette.swatches.filter(s=>s.id!==id);if(count===this.palette.swatches.length)return;this.paletteChanged();this.save();this.notify();}
 moveSwatch(id:string,delta:number){const a=this.palette.swatches,i=a.findIndex(s=>s.id===id),j=i+delta;if(i<0||j<0||j>=a.length)return;a.splice(j,0,a.splice(i,1)[0]!);this.paletteChanged();this.save();this.notify();}
 importPalette(text:string){const p=parsePalette(text);if(this.palettes.length>=MAX_PALETTES)throw new Error('パレットは32個までです。');this.palettes.push(p);this.paletteId=p.id;this.paletteChanged();this.save();this.notify();}
}
