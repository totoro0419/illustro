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
export type Padded=Readonly<{rgba:number;width:number;height:number}>;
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
  prepareBatch(inputs:readonly Readonly<{bytes:Uint8Array|number|Padded;descriptor:RasterBlockDescriptor}>[]):PreparedBlockBatch{
    // A compact colour only exists in the working set. Keep the external snapshot
    // validator byte-only and give every logical block its own durable ID.
    const buffers:Uint8Array[]=[],paddedColors:Padded[]=[];
    for(const {descriptor,bytes} of inputs){
      if(!(bytes instanceof Uint8Array)){
        const rgba=typeof bytes==='number'?bytes:bytes.rgba;
        const b=descriptor.bounds;
        if(descriptor.sampleEncoding!=='rgba.unorm8.v1'||b.x0!==0||b.y0!==0||b.x1!==256||b.y1!==256||
           !Number.isInteger(rgba)||rgba<0||rgba>0xffffffff)throw new Error('invalid solid block');
        if(typeof bytes!=='number'){
          const {width,height}=bytes;
          if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>256||height>256||
             width===256&&height===256||!rgba)throw new Error('invalid padded block');
          paddedColors.push(Object.freeze({rgba,width,height}));
        }
      }else{validateInput({descriptor,bytes});buffers.push(bytes);}
    }
    const owned=this.transfer.transferBatch(buffers);
    if(owned.length!==buffers.length)throw new Error('transfer batch mismatch');
    let index=0,pad=0;
    const entries=inputs.map(({descriptor,bytes})=>{
      const block=bytes instanceof Uint8Array?pack(descriptor,owned[index++]!):
        Object.freeze({descriptor,length:256*256*4,data:typeof bytes==='number'?bytes:paddedColors[pad++]!});
      return Object.freeze({id:this.ids.block(),block});
    });
    return Object.freeze({entries:Object.freeze(entries)});
  }
  publishPrepared(batch:PreparedBlockBatch){for(const entry of batch.entries){if(this.blocks.has(entry.id))throw new Error('duplicate block id');}
    for(const entry of batch.entries)this.blocks.set(entry.id,entry.block);return Object.freeze(batch.entries.map(x=>x.id));}
  rollbackPrepared(batch:PreparedBlockBatch){for(const entry of batch.entries)this.blocks.delete(entry.id);}
  restoreBlocks(descriptors:ReadonlyMap<BlockId,RasterBlockDescriptor>,payloads:ReadonlyMap<string,Uint8Array>,consume=false){
    // Only the worker path owns the input buffers. Move independent whole
    // buffers in bounded batches, once even when several blocks share one.
    // Never detach an arena containing other sections of an imported file.
    const owners=new Map<ArrayBufferLike,Uint8Array|null>();
    if(consume&&typeof (globalThis as {structuredClone?:Clone}).structuredClone==='function'){
      for(const bytes of payloads.values()){
        const buffer=bytes.buffer;
        if(!(buffer instanceof ArrayBuffer))continue;
        if(bytes.byteOffset||bytes.byteLength!==buffer.byteLength)owners.set(buffer,null);
        else if(!owners.has(buffer))owners.set(buffer,bytes);
      }
      const batch:Uint8Array[]=[];
      const move=()=>{
        const owned=defaultOwnershipTransfer.transferBatch(batch);
        for(let i=0;i<batch.length;i++)owners.set(batch[i]!.buffer,owned[i]!);
        batch.length=0;
      };
      for(const bytes of owners.values()){
        if(bytes)batch.push(bytes);
        if(batch.length===64)move();
      }
      if(batch.length)move();
    }
    for(const [id,descriptor] of descriptors){
      const input=payloads.get(id);
      if(!input)throw new Error('missing required block payload');
      if(this.blocks.has(id))throw new Error('duplicate block id');
      const transferred=owners.get(input.buffer),bytes=transferred??input;
      validateInput({descriptor,bytes});
      const packed=pack(descriptor,bytes);
      // Parsed descriptors are frozen. Only mixed tiles from borrowed
      // buffers still require a private copy.
      this.blocks.set(id,!transferred&&packed.data instanceof Uint8Array?Object.freeze({...packed,data:bytes.slice()}):packed);
    }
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
    if(!Number.isSafeInteger(src)||!Number.isSafeInteger(dest)||!Number.isSafeInteger(stride)||
      !Number.isSafeInteger(width)||!Number.isSafeInteger(height)||
      src<0||dest<0||stride<0||width<0||height<0||src%pitch+width>pitch||
      src+(height-1)*pitch+width>b.length/4||dest+(height-1)*stride+width>out.length/4)throw Error('invalid block copy');
    if(width===0||height===0)return;
    if(!(b.data instanceof Uint8Array)){
      copyFlat(b.data,new Uint32Array(out.buffer,out.byteOffset,out.length/4),dest,stride,src,pitch,width,height);
    }else if(pitch===width&&stride===width){
      const n=width*height*4;
      out.set(src===0&&n===b.data.length?b.data:b.data.subarray(src*4,src*4+n),dest*4);
    }else{
      // A direct byte view avoids the typed-array species lookup for every
      // 128/256-pixel row while preserving nonzero source offsets.
      const {buffer,byteOffset}=b.data;
      for(let row=0;row<height;row++,src+=pitch,dest+=stride)
        out.set(new Uint8Array(buffer,byteOffset+src*4,width*4),dest*4);
    }
  }
  /** Tight nonzero-alpha rectangle, including partially covered pixels.
   * Only the first and last samples of a run can expand a row's box. */
  coveredRGBA(id:BlockId,width:number,height:number){
    const b=this.blocks.get(id);
    if(!b||b.descriptor.sampleEncoding!=='rgba.unorm8.v1'||b.length!==256*256*4||
       width<1||height<1||width>256||height>256)throw Error('invalid coverage block');
    const a=b.data;
    if(!(a instanceof Uint8Array)){
      const flat=typeof a==='number',word=flat?a:a.rgba;
      return new Uint8Array(Uint32Array.of(word).buffer)[3]
        ?{x0:0,y0:0,x1:flat?width:Math.min(width,a.width),y1:flat?height:Math.min(height,a.height)}:null;
    }
    let x0=width,y0=height,x1=0,y1=0;
    for(let y=0;y<height;y++){
      const row=y*1024+3;
      let x=0;
      while(x<width&&!a[row+x*4])x++;
      if(x===width)continue;
      x0=Math.min(x0,x);y0=Math.min(y0,y);y1=y+1;
      let end=width;
      while(end>x1&&end>x+1&&!a[row+end*4-4])end--;
      x1=Math.max(x1,end);
      if(!x0&&x1===width){
        // The two corner pixels settle the common opaque case.
        for(let j=height-1;j>y;j--){
          const last=j*1024+3;
          let i=0;while(i<width&&!a[last+i*4])i++;
          if(i<width){y1=j+1;break;}
        }
        break;
      }
    }
    return x1?{x0,y0,x1,y1}:null;
  }
  solidRGBA(id:BlockId,width=256,height=256){
    const block=this.blocks.get(id);
    if(block?.descriptor.sampleEncoding!=='rgba.unorm8.v1'||block.length!==256*256*4)return;
    const data=block.data;
    if(typeof data==='number')return data;
    if(!(data instanceof Uint8Array)&&width>0&&height>0&&width<=data.width&&height<=data.height)
      return data.rgba;
  }
  descriptor(id:BlockId){const b=this.blocks.get(id);if(!b)throw new Error('missing block');return b.descriptor;}
}
export function validateInput(input:BlockInput){const b=input.descriptor.bounds;for(const n of [b.x0,b.y0,b.x1,b.y1])if(!Number.isInteger(n)||n<0||n>256)throw new Error('invalid block bounds');
  if(b.x1<=b.x0||b.y1<=b.y0)throw new Error('empty block');const expected=(b.x1-b.x0)*(b.y1-b.y0)*bytesPerPixel(input.descriptor.sampleEncoding);
  if(input.bytes.byteLength!==expected)throw new Error('block byte length mismatch');}
