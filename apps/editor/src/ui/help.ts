/** UI-008: optional user guidance, with direct links to installed commands. */
const KEY='illustro.c04.help.opened.v1';
type HelpEntry=Readonly<{title:string;description:string;command:string}>;
const entries:readonly HelpEntry[]=[
  {title:'作品を作る・開く',description:'新規キャンバスを作るか、作品ファイルを開きます。ホームからも操作できます。',command:'new'},
  {title:'ブラシと消しゴムを使う',description:'筆の見本を押して、近くに開く候補から選びます。太さは画面下で変えます。',command:'brushPage'},
  {title:'色を選ぶ',description:'今の色を押し、色相を決めてから明るさと鮮やかさを選びます。「色の詳細」で色コードやパレットを使えます。',command:'colorPage'},
  {title:'レイヤーを編集する',description:'レイヤーの選択、順番、表示、合成などを管理します。',command:'layer'},
  {title:'元に戻す・やり直す',description:'戻す・やり直すの矢印で元に戻したり、やり直したりします。',command:'undo'},
  {title:'作品を保存する',description:'レイヤー情報を残す保存と、PNGなど1枚画像への書き出しは別です。',command:'save'},
  {title:'作業場を調整する',description:'右側の幅、パネルの順番、保存済み配置やキー設定を変更します。',command:'workspaceToggle'},
  {title:'機能名から探す',description:'機能検索で名前を調べ、その場で起動できます。',command:'commandSearchOpen'},
  {title:'集中して描く',description:'集中表示は道具や選択範囲を変えずに余分な表示だけ隠します。',command:'c04FocusToggle'},
];
export function installEditorHelp(){
  const shortcuts=document.getElementById('featureShortcuts');
  if(!shortcuts)return;
  const button=document.createElement('button');button.type='button';button.id='c04HelpOpen';
  button.textContent='使い方';button.title='Illustroの使い方を開く';
  button.setAttribute('aria-label','使い方を見る');
  button.dataset.new=(()=>{try{return localStorage.getItem(KEY)?'false':'true';}catch{return 'false';}})();
  shortcuts.append(button);
  const dialog=document.createElement('dialog');dialog.className='c04-help-dialog';dialog.id='c04HelpDialog';
  const heading=document.createElement('h2');heading.textContent='Illustroの使い方';
  const intro=document.createElement('p');intro.textContent='必要な操作だけ探せます。説明はいつでも閉じられます。';
  const list=document.createElement('div');list.className='c04-help-list';
  const closing=document.createElement('button');closing.type='button';closing.textContent='閉じる';closing.onclick=()=>dialog.close();
  let gestures:HTMLElement|undefined;
  for(const entry of entries){
    const row=document.createElement('section');
    const label=document.createElement('strong');label.textContent=entry.title;
    const text=document.createElement('p');text.textContent=entry.description;
    if(entry.command==='undo')gestures=text;
    const jump=document.createElement('button');jump.type='button';jump.textContent='場所を表示';
    const target=()=>document.getElementById(entry.command) as HTMLButtonElement|null;
    jump.onclick=()=>{
      dialog.close();
      if(document.getElementById('handTools')?.ariaExpanded==='true')document.getElementById('handTools')?.click();
      const visible=(item:HTMLElement|null)=>item?.getClientRects().length?item:null;
      const alternate:Record<string,string>={new:'fileActionsOpen',brushPage:'studioBrush',colorPage:'studioColor',layer:'studioLayerTarget',workspaceToggle:'studioSettings'};
      let node=visible(document.querySelector<HTMLElement>('[data-link="'+entry.command+'"]'))||visible(target())||visible(document.getElementById(alternate[entry.command]??''));
      if(entry.command==='brushPage'||entry.command==='colorPage')node=visible(document.getElementById(alternate[entry.command]!))??node;
      if(entry.command==='new'||entry.command==='c04FocusToggle'){
        const parent=document.getElementById(entry.command==='new'?'fileActions':'viewActions');
        if(parent&&!parent.matches(':popover-open'))parent.showPopover();
        node=visible(target())??node;
      }
      if(!node&&entry.command==='undo'){
        document.dispatchEvent(new CustomEvent('show-history'));
        node=document.getElementById('undo');
      }
      if(!node)node=document.getElementById('fileActionsOpen');
      if(node){
        node.scrollIntoView({block:'nearest'});node.focus({preventScroll:true});
        node.classList.add('locationHint');const hint=node;setTimeout(()=>hint.classList.remove('locationHint'),2800);
      }
    };
    row.append(label,text,jump);list.append(row);
  }
  const settings=document.createElement('button');settings.type='button';settings.textContent='指の操作設定';
  settings.onclick=()=>{dialog.close();document.dispatchEvent(new CustomEvent('studio-setting',{detail:'gesture'}));};
  list.append(settings);
  dialog.append(heading,intro,list,closing);document.body.append(dialog);
  button.onclick=()=>{
    button.dataset.new='false';
    try{localStorage.setItem(KEY,'opened');}catch{/* no persist */}
    const assigned=Array.from(document.querySelectorAll<HTMLSelectElement>('.c04-gesture-settings select'),(s,i)=>(i+2)+'本指で'+(s.selectedOptions[0]?.textContent??'無効'));
    const keys=['undo','redo'].map((id,i)=>{
      const custom=document.getElementById(id)?.dataset.boundKeys;
      return (i?'やり直す Ctrl+Y / Ctrl+Shift+Z':'戻す Ctrl+Z')+(custom?' / '+custom:'');
    });
    if(gestures)gestures.textContent=assigned.concat(matchMedia('(pointer:fine)').matches?keys:[]).join(' ・ ');
    dialog.showModal();
  };
}
