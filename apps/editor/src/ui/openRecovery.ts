import {appChoose} from './appDialogs';
import type {WorkEntry} from '../persistence/workLibrary';

const key=(id:string)=>'illustro.open-in-progress.v1.'+id;
export function interruptedOpen(id:string){
  try{return !!localStorage.getItem(key(id));}catch{return false;}
}
// A process exit can bypass catch/finally. A marker is only a reason to
// offer choices. It is never proof of corruption and never edits the work.
export function watchOpen(id:string){
  const token=crypto.randomUUID();
  try{localStorage.setItem(key(id),token);}catch{}
  return ()=>{
    try{if(localStorage.getItem(key(id))===token)localStorage.removeItem(key(id));}catch{}
  };
}
export type OpenMode='normal'|'light'|'prefix'|'previous'|'export'|'picture'|'backup';
export function recoveryChoices(entry:WorkEntry,reason:'manual'|'interrupted'|'failed',available:{picture:string|null;backup:boolean}){
  const choices:{value:OpenMode;label:string}[]=[
    {value:'light',label:'軽量モードで復元コピーを開く'},
    {value:'export',label:'開かずに作品ファイルに救出'},
  ];
  if(entry.protectedThrough!=='0'||entry.previous)choices.push({value:'prefix',label:'読めるところまでコピー'});
  if(entry.previous)choices.push({value:'previous',label:'前の保存からコピー'});
  if(available.picture)choices.push({value:'picture',label:available.picture===entry.revisionId?'履歴なしで画像からコピー':'別の時点の画像からコピー'});
  if(available.backup)choices.push({value:'backup',label:'保存済みファイルを取り出す'});
  choices.push({value:'normal',label:'通常どおり開く'});
  const title=reason==='interrupted'?'前回の読み込みが途中で止まった可能性があります。':
    reason==='failed'?'最新の保存を開けませんでした。':'作品の復元方法を選んでください。';
  return appChoose(title+'\n「'+entry.name+'」\n復元は別作品に保存します。軽量モードでは線の見え方が少し変わる場合があります。途中までのコピーや前の保存には最後の編集が含まれないことがあります。'+
    (available.picture?'\n画像からのコピーでは各レイヤーの画素を取り出します。画像の保存時点によっては最後の編集が含まれず、元の履歴、特殊な合成やマスクは引き継ぎません。':''),choices);
}
