import type {BlockId,IdFactory} from '../ids';
import type {LocalDirtyRect,RasterSampleEncoding} from './surface';
import {bytesPerPixel} from './surface';

export interface OwnershipTransfer{transferBatch(bytes:readonly Uint8Array[]):readonly Uint8Array[]}
type Clone=<T>(value:T,options?:{transfer?:readonly ArrayBuffer[]})=>T;
export const defaultOwnershipTransfer:OwnershipTransfer={transferBatch(bytes){
  const buffers:ArrayBuffer[]=[];for(const b of bytes){if(b.byteOffset!==0||b.byteLength!==b.buffer.byteLength)throw new Error('block must own its ArrayBuffer');buffers.push(b.buffer as ArrayBuffer);}
  if(new Set(buffers).size!==buffers.length)throw new Error('duplicate transfer buffer');
  const clone=(globalThis as {structuredClone?:Clone}).structuredClone;if(!clone)throw new Error('structuredClone transfer unavailable');
  return clone(bytes,{transfer:buffers}) as readonly Uint8Array[];
}};

export type RasterBlockDescriptor=Readonly<{sampleEncoding:RasterSampleEncoding;bounds:LocalDirtyRect}>;
export type BlockInput=Readonly<{bytes:Uint8Array;descriptor:RasterBlockDescriptor}>;
// A flat area at the right/bottom of a page still has transparent padding.
type Padded=Readonly<{rgba:number;width:number;height:number}>;
type StoredBlock=Readonly<{descriptor:RasterBlockDescriptor;length:number;data:Uint8Array|number|Padded}>;
function padded(words:Uint32Array,first:number,count:number):Padded|undefined{
  // count is the length of the initial run, including any complete rows.
  const width=Math.min(count,256);
  if((count>=256&&count%256!==0)||words[count]!==0)return;
  let height=width===256?count/256:0;
  if(width<256){
    while(height<256&&words[height*256]===first){
      const start=height*256;
      for(let i=start;i<start+width;i++)if(words[i]!==first)return;
      for(let i=start+width;i<start+256;i++)if(words[i]!==0)return;
      height++;
    }
  }
  for(let i=height*256;i<words.length;i++)if(words[i]!==0)return;
  return Object.freeze({rgba:first,width,height});
}
function copyFlat(data:number|Padded,words:Uint32Array,dest:number,stride:number,src:number,pitch:number,width:number,height:number){
  const x=src%pitch,y=Math.floor(src/pitch);
  const span=typeof data==='number'?width:Math.max(0,Math.min(width,data.width-x));
  for(let row=0;row<height;row++,dest+=stride){
    if(typeof data==='number')words.fill(data,dest,dest+width);
    else{
      const end=dest+(row+y<data.height?span:0);
      words.fill(data.rgba,dest,end);
      if(end<dest+width)words.fill(0,end,dest+width);
    }
  }
}
function pack(descriptor:RasterBlockDescriptor,bytes:Uint8Array):StoredBlock{
  const length=bytes.length;
  if(descriptor.sampleEncoding==='rgba.unorm8.v1'&&bytes.byteOffset%4===0){
    // Native words are internal only. Serialize the original RGBA bytes, even
    // for transparent pixels with nonzero RGB.
    const words=new Uint32Array(bytes.buffer,bytes.byteOffset,length/4),first=words[0]!;
    let i=1;while(i<words.length&&words[i]===first)i++;
    if(i===words.length)return Object.freeze({descriptor,length,data:first});
    if(first&&words.length===256*256){
      const data=padded(words,first,i);
      if(data)return Object.freeze({descriptor,length,data});
    }
  }
  return Object.freeze({descriptor,length,data:bytes});
}
function unpack(b:StoredBlock){
  if(b.data instanceof Uint8Array)return b.data.slice();
  if(typeof b.data==='number')return new Uint8Array(new Uint32Array(b.length/4).fill(b.data).buffer);
  const words=new Uint32Array(b.length/4);
  copyFlat(b.data,words,0,256,0,256,256,256);
  return new Uint8Array(words.buffer);
}
export type PreparedBlockBatch=Readonly<{entries:readonly Readonly<{id:BlockId;block:StoredBlock}>[]}>;

export class CanonicalTileStore{
  private readonly blocks=new Map<BlockId,StoredBlock>();
  constructor(private readonly ids:IdFactory,readonly transfer:OwnershipTransfer=defaultOwnershipTransfer){}
  get blockCount(){return this.blocks.size;}
  get allocatedBytes(){let n=0;for(const b of this.blocks.values())n+=typeof b.data==="number"?(b.data?4:0):b.data instanceof Uint8Array?b.length:12;return n;}
  has(id:BlockId){return this.blocks.has(id);}
  prepareBatch(inputs:readonly Readonly<{bytes:Uint8Array|number;descriptor:RasterBlockDescriptor}>[]):PreparedBlockBatch{
    // A scalar only exists in the working set. Keep the external snapshot
    // validator byte-only and give every logical block its own durable ID.
    const buffers:Uint8Array[]=[];
    for(const {descriptor,bytes} of inputs){
      if(typeof bytes==='number'){
        const b=descriptor.bounds;
        if(descriptor.sampleEncoding!=='rgba.unorm8.v1'||b.x0!==0||b.y0!==0||b.x1!==256||b.y1!==256||
           !Number.isInteger(bytes)||bytes<0||bytes>0xffffffff)throw new Error('invalid solid block');
      }else{validateInput({descriptor,bytes});buffers.push(bytes);}
    }
    const owned=this.transfer.transferBatch(buffers);
    if(owned.length!==buffers.length)throw new Error('transfer batch mismatch');
    let index=0;
    const entries=inputs.map(({descriptor,bytes})=>{
      const block=typeof bytes==='number'?Object.freeze({descriptor,length:256*256*4,data:bytes}):pack(descriptor,owned[index++]!);
      return Object.freeze({id:this.ids.block(),block});
    });
    return Object.freeze({entries:Object.freeze(entries)});
  }
  publishPrepared(batch:PreparedBlockBatch){for(const entry of batch.entries){if(this.blocks.has(entry.id))throw new Error('duplicate block id');}
    for(const entry of batch.entries)this.blocks.set(entry.id,entry.block);return Object.freeze(batch.entries.map(x=>x.id));}
  rollbackPrepared(batch:PreparedBlockBatch){for(const entry of batch.entries)this.blocks.delete(entry.id);}
  restore(id:BlockId,descriptor:RasterBlockDescriptor,bytes:Uint8Array){
    if(this.blocks.has(id))throw new Error('duplicate block id');validateInput({descriptor,bytes});
    const packed=pack(Object.freeze({sampleEncoding:descriptor.sampleEncoding,bounds:Object.freeze({...descriptor.bounds})}),bytes);
    // Uniform and padded tiles contain only values. Only mixed tiles need
    // an independent copy of the caller's buffer.
    this.blocks.set(id,packed.data instanceof Uint8Array?Object.freeze({...packed,data:bytes.slice()}):packed);
  }
  entries(){return Object.freeze([...this.blocks.entries()].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0).map(([id,b])=>Object.freeze({id,descriptor:b.descriptor,bytes:unpack(b)})));}
  readCopy(id:BlockId){const b=this.blocks.get(id);if(!b)throw new Error('missing block');return unpack(b);}
  transferCopy(id:BlockId,allowPadding=false):{id:string;solid:number;length:number;width?:number;height?:number}|{id:string;bytes:Uint8Array}{
    const b=this.blocks.get(id);
    if(!b)throw Error('missing block');
    if(allowPadding&&typeof b.data!=='number'&&!(b.data instanceof Uint8Array)){
      const {rgba,width,height}=b.data;
      return {id,solid:rgba,length:b.length,width,height};
    }
    return typeof b.data==='number'&&b.length===256*256*4?{id,solid:b.data,length:b.length}:{id,bytes:unpack(b)};
  }
  // Compare in place before allocating a tile. Partial edges must match
  // the zero padding produced by a full raster replacement as well.
  classifyRGBA(id:BlockId|undefined,source:Uint32Array,start:number,stride:number,w:number,h:number):'shared'|'empty'|'changed'{
    const b=id&&this.blocks.get(id);
    const eligible=b&&b.descriptor.sampleEncoding==='rgba.unorm8.v1'&&b.length===256*256*4;
    const solid=eligible&&typeof b.data==='number'?b.data:undefined;
    if(eligible&&typeof b.data!=='number'&&!(b.data instanceof Uint8Array)&&b.data.width===w&&b.data.height===h){
      for(let row=0;row<h;row++){
        const offset=start+row*stride;
        for(let x=0;x<w;x++)if(source[offset+x]!==b.data.rgba)return this.classifyRGBA(undefined,source,start,stride,w,h);
      }
      return 'shared';
    }
    const mixed=eligible&&b.data instanceof Uint8Array&&b.data.byteOffset%4===0
      ?new Uint32Array(b.data.buffer,b.data.byteOffset,b.length/4):null;
    let same=!!mixed||solid!==undefined;
    if(mixed){
      for(let y=0;y<h;y++){
        const at=start+y*stride,row=y*256;
        let x=0;while(x<w&&source[at+x]===mixed[row+x])x++;
        if(x!==w){same=false;break;}
      }
      if(same){
        if(w!==256||h!==256){
          for(let y=0;y<256;y++)for(let x=y<h?w:0;x<256;x++)if(mixed[y*256+x])return 'changed';
        }
        return 'shared';
      }
    }else if(solid!==undefined){
      for(let y=0;y<h;y++){
        const at=start+y*stride;
        let x=0;while(x<w&&source[at+x]===solid)x++;
        if(x!==w){same=false;break;}
      }
      if(same&&!solid)return 'empty';
    }
    if(!same){
      for(let y=0;y<h;y++,start+=stride){
        let x=0;while(x<w&&!source[start+x])x++;
        if(x!==w)return 'changed';
      }
      return 'empty';
    }
    if(w!==256||h!==256)return 'changed';
    return 'shared';
  }
  // Source, destination and strides in RGBA pixels. No view of the canonical
  // buffer crosses the ownership boundary, even for a one-pixel read.
  copyRGBA(id:BlockId,out:Uint8Array,dest:number,stride:number,src:number,width:number,height:number){
    const b=this.blocks.get(id);
    if(!b||b.descriptor.sampleEncoding!=='rgba.unorm8.v1')throw Error('expected RGBA block');
    const pitch=b.descriptor.bounds.x1-b.descriptor.bounds.x0;
    if(src<0||dest<0||width<0||height<0||src%pitch+width>pitch||
      src+(height-1)*pitch+width>b.length/4||dest+(height-1)*stride+width>out.length/4)throw Error('invalid block copy');
    if(!(b.data instanceof Uint8Array)){
      copyFlat(b.data,new Uint32Array(out.buffer,out.byteOffset,out.length/4),dest,stride,src,pitch,width,height);
    }else for(let row=0;row<height;row++,src+=pitch,dest+=stride)
      out.set(b.data.subarray(src*4,(src+width)*4),dest*4);
  }
  solidRGBA(id:BlockId){
    const block=this.blocks.get(id);
    return block?.descriptor.sampleEncoding==='rgba.unorm8.v1'&&block.length===256*256*4&&typeof block.data==='number'?block.data:undefined;
  }
  descriptor(id:BlockId){const b=this.blocks.get(id);if(!b)throw new Error('missing block');return b.descriptor;}
}
export function validateInput(input:BlockInput){const b=input.descriptor.bounds;for(const n of [b.x0,b.y0,b.x1,b.y1])if(!Number.isInteger(n)||n<0||n>256)throw new Error('invalid block bounds');
  if(b.x1<=b.x0||b.y1<=b.y0)throw new Error('empty block');const expected=(b.x1-b.x0)*(b.y1-b.y0)*bytesPerPixel(input.descriptor.sampleEncoding);
  if(input.bytes.byteLength!==expected)throw new Error('block byte length mismatch');}
