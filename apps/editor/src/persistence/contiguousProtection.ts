import type {CoreRecoveryPacketV1} from '@illustro/core';
/** In-memory proof of writes already read back and verified in this worker. */
export class ContiguousProtection<T>{
  private ahead=new Map<bigint,T>();value:T|undefined;
  constructor(public through=0n){}
  verified(sequence:bigint,value:T){if(sequence<=this.through)return;this.ahead.set(sequence,value);while(this.ahead.has(this.through+1n)){this.through++;this.value=this.ahead.get(this.through);this.ahead.delete(this.through);}}
  get pending(){return this.ahead.size;}
}

// Keep independent journal files and per-stroke undo boundaries. Only combine
// adjacent brush records already waiting, never delay a lone stroke for a batch.
export const MAX_STROKE_BATCH=8;
export function protectionBatchSize(queue:readonly {packet:CoreRecoveryPacketV1}[]){
  let count=0;
  const first=queue[0]?.packet.handoff;
  if(!first)return 0;
  while(count<queue.length&&count<MAX_STROKE_BATCH){
    const {packet}=queue[count]!,h=packet.handoff;
    if(h.documentId!==first.documentId||h.writerEpochId!==first.writerEpochId||
       BigInt(h.commitSequence)!==BigInt(first.commitSequence)+BigInt(count)||
       h.requiredBlockIds.length||packet.replacementRoot||
       !packet.revision.command.operations.every(op=>op.kind==='brush.stroke'))break;
    count++;
  }
  return Math.max(1,count);
}
