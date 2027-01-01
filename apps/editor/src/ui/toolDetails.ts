import {icon} from './icons';
import {installWorkspaceDetails} from './workspaceDetails';

/** Each tool keeps its own inputs mounted. Only the active tool can own the second pane. */
export function toolDetails(panel:HTMLDetailsElement,title:string,...fields:Element[]){
  const opener=document.createElement('button');
  opener.type='button';opener.className='tool-tune';
  opener.ariaLabel=opener.title=title;opener.innerHTML=icon('tune');
  const page=installWorkspaceDetails(title,'documentBox',opener);
  page.body.classList.add('tool-options');
  page.body.append(...fields);
  const close=()=>{if(!page.detail.hidden)page.show(false);};
  panel.addEventListener('toggle',()=>{if(!panel.open)close();});
  document.addEventListener('illustro:panel-jump',close);
  const bar=document.createElement('div');bar.className='tool-primary-actions';
  bar.append(opener);
  panel.querySelector(':scope > summary')!.after(bar);
  return {...page,bar,opener,close};
}
