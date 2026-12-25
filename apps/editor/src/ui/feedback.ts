// Keep status text in the live region. Only suppress visual echoes of local,
// immediately visible changes. External work and warnings always take priority.
export function feedback(text:string){
  if(!text||/^(描画できます。|新規キャンバスを開くか、)/.test(text))return 'quiet';
  if(/失敗|できません|できな|ありません|エラー|不足|確認して|してください|必要です|警告|保護|上限|未保存|別の|ロック中|対象外|時間が|中断|できず|ませんでした|復旧/.test(text))return 'important';
  if(/中です。?$|中…$|しています。?$|待っています。?$/.test(text))return 'pending';
  if(/保存|書き出し|書き出す|ファイル|共有|読み込|クリップボード|ダウンロード|バックアップ|同期|復元|救出|書き込|取込|読み取り/.test(text))return 'result';
  if(/^(?:前の状態に戻しました。|取り消した操作をやり直しました。|取り消した線をやり直します。)$/.test(text)||
    /^[^。！？\n]*(?:反映|変更|追加|適用|削除|取消|取り消|切り替え|解除|選択|複製|移動|結合|作成|設定|更新|消去|塗りつぶ|表示|非表示|登録|回転|反転|並べ替え|ロック|編集|無効に|有効に|調整|配置|分割|統合|拡大|縮小|確定|終了|リセット)しました。?$/.test(text)||
    /^[^。！？\n]*(?:を選びました|を開きました|を閉じました|に戻しました|を変えました|を隠しました|を消しました|を塗りました|を描きました|を付けました|を外しました)。?$/.test(text))return 'quiet';
  return 'result';
}
export function installFeedback(status:HTMLElement){
 let timeout=0,last='',at=0;
 const hide=()=>{clearTimeout(timeout);status.classList.remove('visible-message');};
 const update=()=>{
   const text=status.textContent?.trim()??'',kind=feedback(text);
   if(text===last&&performance.now()-at<700)return;
   hide();last=text;at=performance.now();
   if(kind==='quiet')return;
   const display=()=>{
     if(kind==='pending'&&document.querySelector('#studioProgress:not([hidden])'))return;
     status.classList.add('visible-message');
     if(kind==='result')timeout=window.setTimeout(hide,3000);
   };
   if(kind==='pending')timeout=window.setTimeout(display,420);else display();
 };
 new MutationObserver(update).observe(status,{childList:true,characterData:true,subtree:true});
 document.addEventListener('pointerdown',()=>{
   if(status.classList.contains('visible-message')&&feedback(last)==='result')hide();
 },true);
 // Local editor status outputs also serve screen readers. Never hide controls,
 // numeric values, validation errors or prompts contained in an output.
 const dock=document.getElementById('rightDock')!;
 new MutationObserver(records=>{
   for(const {target} of records){
     const out=target instanceof HTMLOutputElement?target:target.parentElement;
     if(!(out instanceof HTMLOutputElement)||out.getAttribute('role')!=='status')continue;
     const text=out.textContent?.trim()??'';
     out.classList.toggle('quietFeedback',!!text&&!out.childElementCount&&feedback(text)==='quiet');
   }
 }).observe(dock,{childList:true,subtree:true,characterData:true});
}
