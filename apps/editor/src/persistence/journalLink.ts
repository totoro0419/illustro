// A new writer always has its own namespace. Only closed prefixes of earlier
// writers are referenced, never mutable head files, unconfirmed tails or caches.
export type SavedPoint={writerEpochId:string;revisionId:string;protectedThrough:string};
export const LINK='illustro.journal-link.v1';
export type JournalLink={
  schema:typeof LINK;documentId:string;writerEpochId:string;origin:string;
  segments:SavedPoint[];parent:SavedPoint;redoIds?:readonly string[];
};
const validId=(id:string)=>typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
function checkPoint(p:SavedPoint){
  if(!validId(p.writerEpochId)||!validId(p.revisionId)||typeof p.protectedThrough!=='string'||
    !/^(0|[1-9]\d{0,19})$/.test(p.protectedThrough)||BigInt(p.protectedThrough)>100000n)
    throw Error('Invalid journal endpoint');
}
export function validateLink(link:JournalLink,session:{documentId:string;writerEpochId:string}){
  if(link.schema!==LINK||link.writerEpochId!==session.writerEpochId||link.documentId!==session.documentId||
     !validId(link.origin)||link.origin===session.writerEpochId||!Array.isArray(link.segments)||
     link.segments.length>4096||link.redoIds!==undefined&&(!Array.isArray(link.redoIds)||!link.redoIds.every(validId)))
    throw Error('Invalid journal link');
  checkPoint(link.parent);
  const seen=new Set([session.writerEpochId]);
  for(const [index,segment] of link.segments.entries()){
    checkPoint(segment);
    if(seen.has(segment.writerEpochId)||segment.protectedThrough==='0'||index>0&&segment.writerEpochId===link.origin)
      throw Error('Cyclic journal link');
    seen.add(segment.writerEpochId);
  }
  if(link.parent.protectedThrough!=='0'){
    const end=link.segments.at(-1);
    if(!end||end.writerEpochId!==link.parent.writerEpochId||end.protectedThrough!==link.parent.protectedThrough||
      end.revisionId!==link.parent.revisionId)throw Error('Journal parent mismatch');
  }else if(seen.has(link.parent.writerEpochId))throw Error('Invalid empty journal parent');
}
export function linkFrom(entry:SavedPoint&{documentId:string},prior:JournalLink|undefined,writerEpochId:string,redoIds?:readonly string[]):JournalLink{
  const parent={writerEpochId:entry.writerEpochId,protectedThrough:entry.protectedThrough,revisionId:entry.revisionId};
  const segments=prior?.segments.slice()??[];
  if(parent.protectedThrough!=='0')segments.push(parent);
  const link:JournalLink={schema:LINK,documentId:entry.documentId,writerEpochId,origin:prior?.origin??entry.writerEpochId,
    segments,parent,...(redoIds?.length?{redoIds}:{})};
  validateLink(link,{documentId:entry.documentId,writerEpochId});
  return link;
}
