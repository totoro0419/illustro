// Small cache tiles already fit in memory. Avoid a Blob, stream piping
// and an entire fetch Response per 64 KiB. Start the reader before writing:
// codecs are allowed to apply backpressure before the writer can close.
export async function transformTile(stream:CompressionStream|DecompressionStream,bytes:Uint8Array,limit:number){
 const writer=stream.writable.getWriter(),reader=stream.readable.getReader();
 const read=async()=>{
  const pieces:Uint8Array[]=[];
  let length=0;
  for(;;){
   const {value,done}=await reader.read();
   if(done)break;
   length+=value.byteLength;
   if(length>limit){
    await reader.cancel();
    throw Error('projection tile output too large');
   }
   pieces.push(value);
  }
  // Codecs can keep a much larger backing store than the visible range.
  // Keep an exact-size buffer when this output enters the save cache.
  const out=new Uint8Array(length);
  let at=0;
  for(const piece of pieces){out.set(piece,at);at+=piece.length;}
  return out;
 };
 const [result]=await Promise.all([read(),writer.write(bytes as Uint8Array<ArrayBuffer>),writer.close()]);
 return result;
}
