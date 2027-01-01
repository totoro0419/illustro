// Cache format, independent from the work file and the recovery journal.
export const PREVIEW_VERSION=2;
export type PreviewSize='tiny'|'card'|'large';
export type PreviewImages={card:Blob;tiny?:Blob;large?:Blob};

// Reject a malformed or unbounded image before asking the decoder to allocate.
// PNG dimensions alone are insufficient: actually decode each new cache entry.
export async function previewDimensions(blob:Blob){
  if(blob.type!=='image/png'||blob.size>8*1024*1024)throw Error('Invalid preview type or length');
  const header=new DataView(await blob.slice(0,24).arrayBuffer());
  const width=header.getUint32(16),height=header.getUint32(20);
  if(header.getUint32(0)!==0x89504e47||header.getUint32(4)!==0x0d0a1a0a||
    width<1||height<1||width>1024||height>1024)throw Error('Invalid preview dimensions');
  return {width,height};
}

async function decode(blob:Blob){
  const {width,height}=await previewDimensions(blob);
  const bitmap=await createImageBitmap(blob);
  if(bitmap.width!==width||bitmap.height!==height){bitmap.close();throw Error('Preview decode mismatch');}
  return bitmap;
}

export async function previewImages(master:Blob):Promise<PreviewImages>{
  const source=await decode(master);
  const images:PreviewImages={card:master};
  let current:ImageBitmap|OffscreenCanvas=source;
  try{
    if(typeof OffscreenCanvas!=='function'||!OffscreenCanvas.prototype.convertToBlob)return images;
    // Never upscale. Halve in stages so fine strokes do not fall between samples
    // on browsers without a high-quality minification filter.
    for(const limit of [512,256,128]){
      const edge=Math.max(current.width,current.height);
      if(edge<=limit)continue;
      const canvas=new OffscreenCanvas(Math.max(1,Math.round(source.width*limit/Math.max(source.width,source.height))),
        Math.max(1,Math.round(source.height*limit/Math.max(source.width,source.height))));
      const ctx=canvas.getContext('2d');
      if(!ctx)return images;
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
      ctx.drawImage(current,0,0,canvas.width,canvas.height);
      if(ctx.isContextLost?.())return images;
      if(current instanceof OffscreenCanvas)current.width=current.height=0;
      current=canvas;
      if(limit===256)continue;
      const blob=await canvas.convertToBlob({type:'image/png'});
      (await decode(blob)).close();
      if(limit===512){images.large=master;images.card=blob;}
      else images.tiny=blob;
    }
    return images;
  }catch{
    // A verified master can still be displayed if a secondary size cannot
    // be encoded on a memory-constrained tablet.
    return images;
  }finally{
    source.close();
    if(current!==source&&current instanceof OffscreenCanvas)current.width=current.height=0;
  }
}
