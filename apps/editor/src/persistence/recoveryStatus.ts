import type {WorkEntry} from './workLibrary';

type Point=Pick<WorkEntry,'writerEpochId'|'revisionId'|'protectedThrough'>;
type Work=Point&Pick<WorkEntry,'documentId'|'updatedAt'|'openedAt'|'previous'>;
export type RecoveryHint={
  headRevisionId?:string;
  covered?:Pick<Point,'revisionId'|'protectedThrough'>;
};
type Candidate=RecoveryHint&Pick<Work,'writerEpochId'|'protectedThrough'|'documentId'|'updatedAt'>;
export const validCount=(value:unknown):value is string=>typeof value==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(value);
// An Undo immediately after opening selects an existing revision. There may
// be no new stroke files in the current writer's directory yet.
export function canRecover(candidate:Pick<Candidate,'protectedThrough'|'headRevisionId'>){
  return validCount(candidate.protectedThrough)&&(candidate.protectedThrough!=='0'||!!candidate.headRevisionId);
}

// Follow the catalog's published ancestry only. An aborted writer's parent
// pointer cannot establish that the catalog received any of its changes.
export function coveredWriters(work:Work|null,parents:ReadonlyMap<string,Point>){
  const result=new Map<string,Point>();
  let point:Point|undefined=work??undefined;
  while(point&&!result.has(point.writerEpochId)){
    result.set(point.writerEpochId,point);
    point=parents.get(point.writerEpochId);
    // Old full bases stored the previous selection only in the catalog.
    if(!point&&work?.previous&&result.size===1)point=work.previous;
  }
  return result;
}

// Manual recovery retains all generations. Only an independent, unpublished
// edit should interrupt the normal Continue action.
export function shouldReview(candidate:Candidate,work:Work|undefined){
  if(!work)return true;
  if(candidate.documentId!==work.documentId)return false;
  const active=candidate.writerEpochId===work.writerEpochId;
  const known=active?work:
    work.previous?.writerEpochId===candidate.writerEpochId?work.previous:candidate.covered;
  if(known&&validCount(known.protectedThrough)&&validCount(candidate.protectedThrough)){
    const count=BigInt(candidate.protectedThrough),published=BigInt(known.protectedThrough);
    if(count!==published)return count>published;
    if(!candidate.headRevisionId||candidate.headRevisionId===known.revisionId)return false;
  }
  if(candidate.headRevisionId===work.revisionId)return false;
  // Undo can change the head without adding a commit. Reopening an artwork
  // does not mean a different, newer selection was ever published.
  if(candidate.headRevisionId)return candidate.updatedAt>work.updatedAt;
  // Legacy records without a head may date a cache write rather than an edit.
  return candidate.updatedAt>Math.max(work.openedAt??0,work.updatedAt);
}
