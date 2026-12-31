import {playMotion,cancelMotion,motion} from './motion';
import type {WorkEntry,CatalogChanges} from '../persistence/workLibrary';
import {normalizeCatalog} from '../persistence/workLibrary';
import type {HomeActions} from './homeShell';
import {workEdits} from './workEdits';

type Ports={
  actions:HomeActions;area:HTMLElement;cards:Map<string,HTMLElement>;selected:Set<string>;
  refresh:()=>void;reload:()=>Promise<boolean>;trash:()=>Promise<void>;showSelection:()=>void;
};

export function workFeedback({actions,area,cards,selected,refresh,reload,trash,showSelection}:Ports){
  const pendingDeletes=new Set<string>(),copies=new Set<string>();
  const trashActions=new Map<string,()=>void>(),favoriteActions=new Map<string,()=>void>();
  let queued=false,animateStar='';
  function redraw(){
    if(queued)return;
    queued=true;
    queueMicrotask(()=>{queued=false;refresh();animateStar='';});
  }
  // Update progress per item, reconcile the catalog just once per group.
  const edits=workEdits((id,settled)=>{mark(id);if(!settled)redraw();});
  const slow=new Map<string,number>();
  function mark(id:string,card=cards.get(id)){
    const copy=copies.has(id),pending=edits.busy(id);
    if(!pending){clearTimeout(slow.get(id));slow.delete(id);}
    if(!card)return;
    if(pending&&!slow.has(id)){
      slow.set(id,window.setTimeout(()=>{
        slow.set(id,0);cards.get(id)?.setAttribute('data-slow','');
      },300));
    }
    card.toggleAttribute('data-slow',slow.get(id)===0);
    card.toggleAttribute('data-writing',pending&&!copy);
    card.setAttribute('aria-busy',String(pending||copy));
    if(copy&&!card.querySelector('.ih-copy-slot')){
      const status=document.createElement('span');status.className='ih-copy-slot';status.role='status';
      status.textContent='複製中';card.append(status);
    }else if(!copy)card.querySelector('.ih-copy-slot')?.remove();
    if(id===animateStar)card.querySelector('.ih-favorite-star')?.classList.add('ih-new-star');
  }
  function notice(message:string,label:string,action:()=>void,temporary=false,targets?:WorkEntry[],owner?:Map<string,()=>void>,dismissible=true){
    const row=document.createElement('div'),text=document.createElement('span'),button=document.createElement('button');
    row.className='ih-catalog-message';text.textContent=message;button.type='button';button.textContent=label;
    row.append(text,button);area.append(row);
    let timer=0,fade=0;
    const pause=()=>{clearTimeout(timer);clearTimeout(fade);cancelMotion(row,'catalog-expire');};
    function clear(){
      pause();row.remove();
      if(owner&&targets)for(const {documentId:id} of targets)if(owner.get(id)===clear)owner.delete(id);
    }
    if(owner&&targets)for(const {documentId:id} of targets)owner.set(id,clear);
    const resume=()=>{
      pause();
      if(!temporary||row.matches(':hover,:focus-within'))return;
      // Keep the original expiry. A late frame never delays dismissal.
      fade=window.setTimeout(()=>playMotion(row,'catalog-expire',[
        {opacity:1},{opacity:.2,translate:'0 6px'}
      ],{duration:motion.exit,easing:motion.depart}),6000-motion.exit);
      timer=window.setTimeout(clear,6000);
    };
    button.onclick=()=>{clear();action();};
    row.onpointerenter=pause;row.onpointerleave=resume;row.addEventListener('focusin',pause);row.addEventListener('focusout',()=>queueMicrotask(()=>{if(row.isConnected)resume();}));
    if(!temporary&&dismissible){
      const dismiss=document.createElement('button');dismiss.type='button';dismiss.ariaLabel='閉じる';dismiss.textContent='×';
      dismiss.onclick=clear;row.append(dismiss);
    }
    resume();
    return clear;
  }
  function onFailure(errors:WorkEntry[],total:number,error:unknown,retry:()=>void){
    if(!errors.length)return;
    if(total>1){
      for(const work of errors)selected.add(work.documentId);
      showSelection();
    }
    const prefix=total>1?total+'件中'+errors.length+'件を変更できませんでした。':errors[0]!.name+'の変更に失敗しました。';
    notice(prefix+(error instanceof Error?error.message:String(error)),'再試行',retry);
  }
  // Selection, failures and pending ids are separate. A filter can remove the
  // affected rows immediately without losing the retry/undo command's targets.
  async function change(items:WorkEntry[],changes:CatalogChanges,batch=false,undo=false){
    const errors:WorkEntry[]=[];
    let reason:unknown,clear=()=>{};
    const single=items[0];if(!single)return;
    if(changes.favorite!==undefined)for(const {documentId:id} of items)favoriteActions.get(id)?.();
    if(undo)clear=notice('お気に入りから外しました','元に戻す',()=>void change(items,{favorite:true}),true,items,favoriteActions);
    if(!batch&&changes.favorite)animateStar=single.documentId;
    const patch=normalizeCatalog(changes);
    const kind=changes.favorite!==undefined?'favorite':changes.tags!==undefined?'organize':'folder';
    await Promise.all(items.map(async work=>{
      const id=work.documentId;selected.delete(id);
      try{await edits.enqueue(id,kind,patch,()=>actions.updateWorkCatalog(id,changes));}
      catch(error){reason=error;errors.push(work);}
    }));
    refresh();
    if(errors.length){
      clear();
      onFailure(errors,items.length,reason,()=>void change(errors,changes,batch));
    }
  }
  async function rename(work:WorkEntry,name:string){
    const id=work.documentId;
    try{
      await edits.enqueue(id,'name',{name,updatedAt:Date.now()},ready=>actions.renameWork(id,name,ready),!actions.activeWork(id));
    }catch(error){onFailure([work],1,error,()=>void rename(work,name));}
    finally{redraw();}
  }
  async function copy(items:WorkEntry[]){
    const targets=items.filter(work=>!copies.has(work.documentId));
    if(!targets.length)return;
    const errors:WorkEntry[]=[],uncertain=new Map<WorkEntry,string>();
    let reason:unknown;
    await Promise.all(targets.map(async work=>{
      const id=work.documentId;selected.delete(id);copies.add(id);
      try{await edits.enqueue(id,'copy',{},async()=>{
        const pendingId=await actions.duplicateWork(id);
        if(pendingId)uncertain.set(work,pendingId);
      });}
      catch(error){errors.push(work);reason=error;}
    }));
    async function reconcile(){
      if(await reload()){
        for(const {documentId:id} of targets){copies.delete(id);mark(id);}
        for(const [work,id] of uncertain){
          if(actions.currentCatalog().works.some(item=>item.documentId===id))continue;
          reason=Error('複製を保存できませんでした。');errors.push(work);
        }
        if(errors.length)onFailure(errors,items.length,reason,()=>void copy(errors));
      }else notice('複製結果を確認できません。','一覧を更新',()=>void reconcile(),false,undefined,undefined,false);
    }
    await reconcile();
  }
  // Undo and the Trash controls share a per-work lock. Never race a
  // permanent removal with a restore of the same saved journal.
  const changingTrash=new Set<string>();
  async function changeTrash(id:string,action:'restore'|'purge'){
    if(changingTrash.has(id))throw Error('この作品のゴミ箱での操作が進行中です。');
    changingTrash.add(id);
    try{
      if(action==='restore')await actions.restoreWork(id);
      else await actions.purgeWork(id);
      trashActions.get(id)?.();
    }finally{changingTrash.delete(id);}
  }
  async function remove(items:WorkEntry[]){
    const targets=items.filter(w=>!pendingDeletes.has(w.documentId));
    if(!targets.length)return;
    const moved:WorkEntry[]=[],errors:WorkEntry[]=[];
    for(const {documentId:id} of targets){
      trashActions.get(id)?.();
      favoriteActions.get(id)?.();
    }
    let cancelled=false,reason:unknown;
    const clear=notice(targets.length===1?'ゴミ箱へ移動':targets.length+'件をゴミ箱へ移動','元に戻す',()=>{
      cancelled=true;
      void jobs.then(async()=>{
        if(!moved.length)return;
        const failed:WorkEntry[]=[];
        const inTrash=await actions.listTrashedWorks().then(items=>new Set(items.map(w=>w.documentId)),()=>null);
        for(const work of moved){
          const id=work.documentId;
          try{
            // If the copy in Trash has already been restored or purged using
            // its own menu, do not send a second restore command.
            if(!inTrash||inTrash.has(id))await changeTrash(id,'restore');
          }catch{failed.push(work);}
        }
        await Promise.all([reload(),trash()]);
        if(failed.length)notice('復元できなかった作品があります。','ゴミ箱を開く',()=>{
          const panel=document.querySelector<HTMLDetailsElement>('#ihWorkTrash')!;
          panel.open=true;panel.scrollIntoView({block:'nearest'});
        });
      });
    },true,targets,trashActions);
    const jobs=Promise.all(targets.map(async work=>{
      const id=work.documentId;selected.delete(id);pendingDeletes.add(id);
      try{
        await edits.enqueue(id,'trash',{trashedAt:Date.now()},async ready=>{
          if(cancelled)return;
          if(await actions.deleteWork(id,()=>{if(cancelled)return false;ready();return true;}))moved.push(work);
        },!actions.activeWork(id));
      }catch(error){reason=error;errors.push(work);}
      finally{pendingDeletes.delete(id);}
    }));
    await jobs;refresh();await trash();
    if(!moved.length)clear();
    onFailure(errors,targets.length,reason,()=>void remove(errors));
  }
  return {apply:edits.apply,hasPending:()=>edits.hasPending()||changingTrash.size>0,mark,change,rename,copy,remove,
    changeTrash,removing:()=>pendingDeletes.size>0};
}
