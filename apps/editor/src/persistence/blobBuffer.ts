/** Return the exact bytes of a native save as a Blob input.
 * A Worker-owned full ArrayBuffer needs no extra 64MB-scale duplicate; a
 * subarray must be copied to avoid accidentally writing unrelated bytes.
 */
export function exactBlobBuffer(bytes:Uint8Array):ArrayBuffer{
  const original=bytes.buffer;
  if(original instanceof ArrayBuffer&&bytes.byteOffset===0&&bytes.byteLength===original.byteLength)
    return original;
  return Uint8Array.from(bytes).buffer;
}

// FileSystemWritableFileStream advances its position after each write.
// Bound the immutable Blob copy even for a very large native document.
export async function writeNativeChunks(bytes:Uint8Array,stream:{write:(data:Blob)=>Promise<void>}){
  const limit=8*1024*1024;
  for(let start=0;start<bytes.length;start+=limit){
    const part=bytes.subarray(start,start+limit);
    const data=part.buffer instanceof ArrayBuffer?part as Uint8Array<ArrayBuffer>:Uint8Array.from(part);
    await stream.write(new Blob([data],{type:'application/octet-stream'}));
  }
}
