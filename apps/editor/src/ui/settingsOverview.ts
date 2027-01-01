// The controls themselves move between Home and the studio. Read live state
// rather than a second copy of saved preferences (storage can be unavailable).
export function reportSettings(panel:HTMLElement,changes:number){
  if(panel.dataset.settingsChanges===String(changes))return;
  panel.dataset.settingsChanges=String(changes);
  window.dispatchEvent(new Event('illustro:settings-changed'));
}

export function installSettingsOverview(root:HTMLElement){
  const page=root.querySelector<HTMLElement>('[data-ih-screen=settings]')!;
  const title=page.querySelector('.ih-page-top')!;
  const filter=document.createElement('button');
  filter.type='button';filter.id='ihChangedSettings';filter.ariaPressed='false';
  const empty=document.createElement('p');empty.id='ihSettingsEmpty';empty.role='status';
  title.append(filter);title.after(empty);
  function render(){
    const en=document.documentElement.lang==='en';
    let changed=0;
    const show=(id:string,label:string,modified:boolean)=>{
      const element=document.getElementById(id);
      const group=element?.closest('details')??element;
      if(!group)return;
      group.toggleAttribute('data-modified',modified);
      if(modified)changed++;
      const header=group.querySelector(':scope > summary');
      if(!header||!label)return;
      let value=header.querySelector('small');
      if(!value){value=document.createElement('small');value.className='ih-setting-current';header.append(value);}
      if(value.textContent!==label)value.textContent=label;
    };
    const count=(id:string)=>Number(document.getElementById(id)?.dataset.settingsChanges)||0;
    const describe=(n:number)=>n?(en?n+' changed':n+'件変更'):(en?'Default':'標準');
    const display=count('ihColorSettings'),slots=count('studioCornerSettings'),bindings=count('shortcutAssignments');
    show('ihColorSettings',describe(display),display>0);
    show('ihCornerSettings',describe(slots),slots>0);
    show('ihShortcutSettings',bindings?(en?bindings+' added':bindings+'件追加'):describe(0),bindings>0);
    show('ihLanguageSettings',en?'English':'日本語',en);
    show('uiAccent','',document.documentElement.dataset.uiAccent!=='amber');
    const only=filter.ariaPressed==='true';
    page.toggleAttribute('data-only-modified',only);
    filter.textContent=en?'Modified only':'変更のみ';
    empty.hidden=!only||changed>0;
    empty.textContent=empty.hidden?'':en?'No settings have been changed.':'変更した設定はありません。';
  }
  filter.onclick=()=>{filter.ariaPressed=String(filter.ariaPressed!=='true');render();};
  window.addEventListener('illustro:settings-changed',render);
  window.addEventListener('illustro:language-change',render);
  render();
  return ()=>{filter.ariaPressed='false';render();};
}
