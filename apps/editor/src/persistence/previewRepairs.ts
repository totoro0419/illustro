import type {PersistenceCoordinator} from './coordinator';
import {PREVIEW_VERSION} from './previewImages';
import type {WorkEntry} from './workLibrary';

type Reason='manual'|'visible'|'broken';
type Status='updating'|'ready'|'failed';
type Ports={
  step:PersistenceCoordinator['repairThumbnail'];
  home:()=>boolean;
  defer:()=>boolean;
  capture:(work:WorkEntry,force:boolean)=>boolean;
  status:(id:string,state:Status)=>void;
  changed:()=>void;
  failedManually?:()=>void;
};
type Job={
  id:string;key:string;head:string;force:boolean;manual:boolean;priority:number;
  attempts:number;after:number;elapsed:number;
};
const keyFor=(work:WorkEntry)=>[work.revisionId,work.thumbnailRevision,work.thumbnailToken].join(':');
export const needsPreview=(work:WorkEntry)=>!work.thumbnailRevision||work.thumbnailRevision!==work.revisionId||
  work.thumbnailVersion!==PREVIEW_VERSION;

// Work is incremental, one decoder at a time. Keep a job across steps so a
// new card becoming visible cannot keep restarting a large work from zero.
export function previewRepairs(ports:Ports){
  let catalog=new Map<string,WorkEntry>();
  const jobs=new Map<string,Job>(),finished=new Map<string,{key:string;failed:boolean}>();
  let timer:ReturnType<typeof setTimeout>|undefined,upcoming=Infinity;
  let running=false,inProgress:Job|undefined;
  function wake(ms=0){
    if(running||!jobs.size||!ports.home()||Date.now()+ms>=upcoming)return;
    clearTimeout(timer);
    upcoming=Date.now()+ms;
    timer=setTimeout(()=>{upcoming=Infinity;void run();},ms);
  }
  function enqueue(work:WorkEntry,reason?:Reason,single=false){
    const id=work.documentId,key=keyFor(work),manual=reason==='manual';
    if(work.trashedAt||(!manual&&reason!=='broken'&&!needsPreview(work)))return;
    const prior=finished.get(id);
    if(!manual&&prior?.key===key){
      if(reason&&prior.failed)ports.status(id,'failed');
      return;
    }
    const priority=manual?(single?4:1):reason==='broken'?3:reason==='visible'?2:0;
    const queued=jobs.get(id);
    if(queued&&queued.key===key&&(!manual||queued.manual)){
      queued.priority=Math.max(priority,queued.priority);
      if(reason==='broken')queued.force=true;
      return;
    }
    finished.delete(id);
    const force=manual||reason==='broken'||work.thumbnailRevision===work.revisionId;
    const live=ports.capture(work,force);
    jobs.set(id,{id,key,head:work.revisionId,force,manual,priority,attempts:0,
      after:Date.now()+(live?1200:0),elapsed:0});
    if(reason)ports.status(id,'updating');
  }
  function sync(works:readonly WorkEntry[]){
    catalog=new Map(works.map(work=>[work.documentId,work]));
    for(const map of [jobs,finished]){
      for(const [id,job] of map){
        const work=catalog.get(id);
        if(!work||keyFor(work)!==job.key){
          map.delete(id);
          if(work)ports.status(id,'ready');
        }
      }
    }
    if(!ports.home())return;
    for(const work of works)enqueue(work);
    wake(80);
  }
  function request(id:string|null,reason:Reason){
    if(id===null){
      for(const work of catalog.values())enqueue(work,reason);
    }else{
      const work=catalog.get(id);
      if(work)enqueue(work,reason,true);
    }
    wake();
  }
  function checkpoint(id:string,revision:string){
    const work=catalog.get(id);
    if(!work||work.revisionId!==revision||!ports.home())return;
    const failed=finished.get(id)?.failed;
    if(failed)finished.delete(id);
    enqueue(work,failed?'broken':undefined);
    wake();
  }
  function saved(id:string,revision:string){
    const job=jobs.get(id);
    if(job?.head!==revision)return false;
    complete(job,false);return true;
  }
  function complete(job:Job,failed:boolean){
    jobs.delete(job.id);finished.set(job.id,{key:job.key,failed});
    // Only announce success after the new token has reached the catalog.
    if(failed){
      ports.status(job.id,'failed');
      if(job.manual&&job.priority===4)ports.failedManually?.();
    }else ports.changed();
  }
  async function run(){
    if(!jobs.size||running||!ports.home())return;
    if(ports.defer()){wake(180);return;}
    const now=Date.now();
    let next=Infinity,job=inProgress;
    if(!job||jobs.get(job.id)!==job){
      job=undefined;
      for(const item of jobs.values()){
        if(item.after>now)next=Math.min(next,item.after);
        else if(!job||item.priority>job.priority)job=item;
      }
    }
    if(!job){wake(Math.max(1,next-now));return;}
    running=true;inProgress=undefined;
    try{
      const {state}=await ports.step(job.id,job.head,job.force,job.manual).catch(()=>({state:'unavailable'}));
      if(jobs.get(job.id)!==job)return;
      job.elapsed+=Math.max(0,Date.now()-now);
      if(state==='complete'||state==='current')complete(job,false);
      else if(state==='pending'&&job.elapsed<25000)inProgress=job;
      else if(state==='pending'||++job.attempts>=3)complete(job,true);
      else job.after=Date.now()+(job.attempts===1?350:1500);
    }finally{
      running=false;wake();
    }
  }
  function reset(){
    clearTimeout(timer);upcoming=Infinity;inProgress=undefined;
    jobs.clear();finished.clear();catalog.clear();
  }
  return {sync,request,checkpoint,saved,reset,
    failed:(id:string)=>finished.get(id)?.failed===true};
}
