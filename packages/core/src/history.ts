import {operationKey,type IdFactory,type LayerId,type OperationKey,type ResourceId,type RevisionId,type TransactionId,type WriterEpochId} from './ids';
import type {LocalDirtyRect} from './raster/surface';

export type CommitStamp=Readonly<{writerEpochId:WriterEpochId;commitSequence:bigint}>;
export type DirtyFootprintHint=Readonly<{layerId:LayerId;tileX:number;tileY:number;bounds:LocalDirtyRect}>;
export type SemanticOperation=Readonly<{
  key:OperationKey;kind:string;schemaVersion:number;targetEntityIds:readonly LayerId[];parameters:Readonly<Record<string,unknown>>;
  algorithmVersionRefs:readonly string[];resourceRefs:readonly ResourceId[];sourceRevisionIds:readonly RevisionId[];
  selectionSnapshotRefs:readonly string[];resultValueRefs:readonly string[];dirtyFootprint:readonly DirtyFootprintHint[];
}>;
export type SemanticOperationDraft=Omit<SemanticOperation,'key'>;
export type Command=Readonly<{version:2;kind:'core.transaction.v2';label:string;operations:readonly SemanticOperation[]}>;
export type Revision<T>=Readonly<{id:RevisionId;parentIds:readonly RevisionId[];transactionId:TransactionId|null;root:T;command:Command|null;commitStamp:CommitStamp|null;committedAt:number}>;
export type RevisionHistoryState<T>=Readonly<{revisions:readonly Revision<T>[];head:RevisionId;redoIds:readonly RevisionId[]}>;

// Revisions generated on first Undo use the same immutable base as the
// final transform. The navigation edge is separate from pixel provenance.
export type AffineStep=Readonly<{dx:number;dy:number;sx:number;sy:number;angle:number;shear:number;cx:number;cy:number;interpolation:'bilinear'|'nearest'|'area'}>;
export type AffineRun=Readonly<{steps:readonly AffineStep[]}>|Readonly<{final:RevisionId;next:RevisionId;index:number}>;
export function affineRun<T>(revision:Revision<T>){
  const op=revision.command?.operations[0];
  if(op?.kind!=='layer.snapshot'||!op.parameters.replacesRaster)return;
  return op.parameters.affineRun as AffineRun|undefined;
}
export function affinePredecessors<T>(revisions:ReadonlyMap<RevisionId,Revision<T>>){
  const result=new Map<RevisionId,RevisionId>();
  for(const r of revisions.values()){
    const run=affineRun(r);
    if(!run)continue;
    if(typeof run!=='object')throw Error('invalid transform history');
    if('steps' in run){
      if(!Array.isArray(run.steps)||!run.steps.length||run.steps.some(step=>
        !step||![step.dx,step.dy,step.sx,step.sy,step.shear,step.angle,step.cx,step.cy].every(Number.isFinite)||
        !step.sx||!step.sy||!Number.isFinite(step.sx*step.sy)||
        !['nearest','bilinear','area'].includes(step.interpolation)))throw Error('invalid transform steps');
      continue;
    }
    const next=revisions.get(run.next),final=revisions.get(run.final);
    const n=next&&affineRun(next),f=final&&affineRun(final);
    if(!n||!f||!('steps' in f)||!Number.isSafeInteger(run.index)||run.index<0||
       !next||!final||!r.parentIds[0]||r.parentIds[0]!==next.parentIds[0]||
       r.command?.operations[0]?.targetEntityIds[0]!==next.command?.operations[0]?.targetEntityIds[0]||
       ('steps' in n?run.final!==next.id||run.index!==n.steps.length-1:n.final!==run.final||n.index!==run.index+1)||
       result.has(next.id))throw Error('invalid transform continuation');
    result.set(next.id,r.id);
  }
  return result;
}

export class RevisionHistory<T>{
  private affineParents=new Map<RevisionId,RevisionId>();
  previous(id:RevisionId){return this.affineParents.get(id)??this.get(id).parentIds[0];}
  private readonly revisions=new Map<RevisionId,Revision<T>>();private headValue:RevisionId;private readonly redoIds:RevisionId[]=[];private undoLimitValue:number|null=null;
  constructor(root:T,private readonly ids:IdFactory,at=0,hydrate?:RevisionHistoryState<T>){
    if(hydrate){
      if(!hydrate.revisions.length)throw new Error('history is empty');
      for(const revision of hydrate.revisions){if(this.revisions.has(revision.id))throw new Error('duplicate revision id');this.revisions.set(revision.id,freezeRevision(revision));}
      if(!this.revisions.has(hydrate.head))throw new Error('history head missing');this.headValue=hydrate.head;
      for(const id of hydrate.redoIds){if(!this.revisions.has(id))throw new Error('redo revision missing');this.redoIds.push(id);}
      validateGraph(this.revisions);this.affineParents=affinePredecessors(this.revisions);return;
    }
    const id=ids.revision();this.headValue=id;this.revisions.set(id,Object.freeze({id,parentIds:Object.freeze([]),transactionId:null,root,command:null,commitStamp:null,committedAt:at}));
  }
  static hydrate<T>(state:RevisionHistoryState<T>,ids:IdFactory){const seed=state.revisions[0];if(!seed)throw new Error('history is empty');return new RevisionHistory(seed.root,ids,0,state);}
  get head(){return this.headValue;}get current(){const r=this.revisions.get(this.headValue);if(!r)throw new Error('missing revision');return r;}get count(){return this.revisions.size;}
  get canUndo(){return this.current.parentIds[0]!==undefined&&(this.undoLimitValue===null||this.redoIds.length<this.undoLimitValue);}
  get undoLimit(){return this.undoLimitValue;}
  setUndoLimit(limit:number|null){
    if(limit!==null&&(!Number.isSafeInteger(limit)||limit<1))throw new Error('履歴の件数が正しくありません。');
    this.undoLimitValue=limit;
  }get canRedo(){return this.redoIds.length>0;}
  get nextRedo(){const id=this.redoIds.at(-1);return id===undefined?null:this.get(id);}
  has(id:RevisionId){return this.revisions.has(id);}get(id:RevisionId){const r=this.revisions.get(id);if(!r)throw new Error('missing revision');return r;}
  snapshot():RevisionHistoryState<T>{return Object.freeze({revisions:Object.freeze([...this.revisions.values()]),head:this.headValue,redoIds:Object.freeze([...this.redoIds])});}
  navigationState(){return {head:this.headValue,redo:[...this.redoIds],limit:this.undoLimitValue};}
  discardUnpublishedRestore(id:RevisionId,prior:Readonly<{head:RevisionId;redo:readonly RevisionId[]}>){
    const current=this.current;
    if(current.id!==id||current.parentIds[0]!==prior.head||current.command?.operations.length!==1||
      current.command.operations[0]?.kind!=='document.history-restore'||prior.redo.some(item=>item===id||!this.has(item)))
      return false;
    this.revisions.delete(id);this.headValue=prior.head;
    this.redoIds.splice(0,this.redoIds.length,...prior.redo);
    return true;
  }
  previewNavigation(steps:readonly ('undo'|'redo')[]){
    let head=this.headValue;
    const redo=[...this.redoIds];
    for(const [index,step] of steps.entries()){
      if(step==='undo'){
        const parent=this.previous(head);
        if(!parent||this.undoLimitValue!==null&&redo.length>=this.undoLimitValue)
          throw Error((index+1)+'番目の手順で、これ以上元に戻せません。');
        redo.push(head);head=parent;
      }else{
        const next=redo.pop();
        if(!next)throw Error((index+1)+'番目の手順で、これ以上やり直せません。');
        head=next;
      }
    }
    return head;
  }
  assertHead(id:RevisionId){if(id!==this.headValue)throw new Error('stale transaction');}
  publish(base:RevisionId,tx:TransactionId,root:T,command:Command,at:number,commitStamp:CommitStamp,id=this.ids.revision(),expected=base){
    this.assertHead(expected);if(this.revisions.has(id))throw Error('duplicate revision id');
    const operations=Object.freeze(command.operations.map(x=>Object.freeze(x)));const cmd=Object.freeze({...command,operations});
    const revision=Object.freeze({id,parentIds:Object.freeze([base]),transactionId:tx,root,command:cmd,commitStamp,committedAt:at}) as Revision<T>;
    const run=affineRun(revision);
    if(run&&'next' in run){
      if(run.next!==expected||this.current.parentIds[0]!==base||this.affineParents.has(expected))throw Error('stale transform history');
      const prior=affineRun(this.current);
      if(!prior||('steps' in prior?run.final!==expected||run.index!==prior.steps.length-1:run.final!==prior.final||run.index!==prior.index-1))throw Error('invalid transform step');
      this.affineParents.set(expected,id);
      this.redoIds.push(expected);
    }else this.redoIds.length=0;
    this.revisions.set(id,revision);this.headValue=id;return revision;}
  undo(){const parent=this.previous(this.headValue);if(parent===undefined||!this.canUndo)return this.current;this.redoIds.push(this.headValue);this.headValue=parent;return this.current;}
  redo(){const next=this.redoIds.pop();if(next===undefined)return this.current;this.headValue=next;return this.current;}
}
export function finalizeOperation(transactionId:TransactionId,operationOrdinal:number,draft:SemanticOperationDraft):SemanticOperation{
  if(!draft.kind.trim()||!Number.isSafeInteger(draft.schemaVersion)||draft.schemaVersion<=0)throw new Error('invalid semantic operation');
  return Object.freeze({...draft,key:operationKey(transactionId,operationOrdinal),targetEntityIds:Object.freeze([...draft.targetEntityIds]),
    parameters:Object.freeze({...draft.parameters}),algorithmVersionRefs:Object.freeze([...draft.algorithmVersionRefs]),resourceRefs:Object.freeze([...draft.resourceRefs]),
    sourceRevisionIds:Object.freeze([...draft.sourceRevisionIds]),selectionSnapshotRefs:Object.freeze([...draft.selectionSnapshotRefs]),
    resultValueRefs:Object.freeze([...draft.resultValueRefs]),dirtyFootprint:Object.freeze(draft.dirtyFootprint.map(x=>Object.freeze({...x,bounds:Object.freeze({...x.bounds})})))});
}
function freezeRevision<T>(revision:Revision<T>):Revision<T>{return Object.freeze({...revision,parentIds:Object.freeze([...revision.parentIds]),command:revision.command?Object.freeze({...revision.command,operations:Object.freeze([...revision.command.operations])}):null,commitStamp:revision.commitStamp?Object.freeze({...revision.commitStamp}):null});}
function validateGraph<T>(revisions:ReadonlyMap<RevisionId,Revision<T>>){
  for(const revision of revisions.values())for(const parent of revision.parentIds){if(parent===revision.id)throw new Error('revision self-parent');if(!revisions.has(parent))throw new Error('revision parent missing');}
  const visiting=new Set<RevisionId>(),done=new Set<RevisionId>();
  // Older files need not store parents before children. Traverse each
  // edge once, without one JavaScript call frame per stroke.
  for(const first of revisions.values()){
    if(done.has(first.id))continue;
    const stack=[{revision:first,index:0}];
    visiting.add(first.id);
    while(stack.length){
      const top=stack[stack.length-1]!,parent=top.revision.parentIds[top.index++];
      if(parent===undefined){
        stack.pop();visiting.delete(top.revision.id);done.add(top.revision.id);
      }else if(!done.has(parent)){
        if(visiting.has(parent))throw new Error('revision cycle');
        visiting.add(parent);
        stack.push({revision:revisions.get(parent)!,index:0});
      }
    }
  }
}
