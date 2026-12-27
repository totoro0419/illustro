import tipIndex from './tipIndex.json';
import {icon} from './icons';

// The compact toolbar shows the current tool. A new drawing starts on the nib.
const tools='下の '+icon('brush')+' 道具';
const effect=icon('effects')+' 効果';
const filters='「レイヤーのフィルター」を開き、「種類を選ぶ」を押します。';
const effectEntry={compact:tools+' → '+effect,wide:'左の '+effect};
const pilots = [
  {
    id:'TIP-002',kicker:'絵からレイヤーを選ぶ',title:'絵からレイヤーを選ぶ',
    summary:'葉っぱと顔が重なっていても、選んだ場所から描きたいレイヤーを探せます。',
    entry:{compact:'右上の '+icon('settings')+' 設定 → ペン・指の設定',wide:'左の '+icon('pick')+' 絵から層を選ぶ'},
    details:'選んだ場所に重なっているレイヤーが候補に出ます。',
    wideSteps:[
      '左の「絵から層を選ぶ」を押し、絵の中の葉っぱをクリックします。',
      '候補から「葉っぱ」を選び、「描画先に選ぶ」を押します。',
      '顔に描くときは、もう一度「絵から層を選ぶ」を押し、顔をクリックして「顔」を選びます。',
    ],
    steps:[
      '描画画面の右上の歯車を押し、「ペン・指の設定」を開きます。',
      '「指で描く」のチェックを外し、設定を閉じます。',
      '絵の上を指で長押しします。候補から「葉っぱ」など描きたいレイヤーを選び、「描画先に選ぶ」を押します。',
      '再び指で線を描くときは「指で描く」をオンに戻します。',
    ],
  },
  {
    id:'TIP-003',kicker:'この一筆',title:'描いた線の色と濃さを変える',
    summary:'線を引き直さずに、マフラーの白い模様を薄い黄色に変えられます。',
    entry:{wide:icon('brush')+' 一筆描く → 下の '+icon('editStroke')+' この一筆'},
    details:'「この一筆」は線を引いた直後に現れます。',
    steps:[
      'ブラシで線を１本引き、画面下の不透明度の横に現れる「この一筆」を押します。',
      '色の丸を押して黄色を選びます。もう一度丸を押し、不透明度を50%にして「この線に反映」を押します。',
      '線だけを別に動かしたいときは、「その他」から「別レイヤーに分離」を選びます。',
    ],
  },
  {
    id:'TIP-006',kicker:'塗りつぶし',title:'花びらをまとめて塗る',
    summary:'１枚ならタップ、何枚かなら横切る、花全体なら囲む。どれも同じバケツで塗れます。',
    entry:{compact:tools+' → '+icon('smartFill')+' 塗り → 自動',wide:'左の '+icon('smartFill')+' バケツ → 下の「自動」'},
    details:'下の道具ボタンは、使う道具に合わせてマークが変わります。',
    steps:[
      '下の道具ボタン（最初はペン先）から「塗り」を選びます。左に道具が並ぶ画面ではバケツを直接押します。',
      '色の丸を押して塗りたい色を選び、画面下の塗り方を「自動」にします。',
      '線で囲まれた花びらの内側を１回押すと、その１枚だけが塗れます。',
      '数枚を塗るなら、押したまま塗りたい花びらを横切って離します。花全体を塗るなら、外側をぐるっと囲んで離します。',
    ],
  },
  {
    id:'TIP-059',kicker:'合成モード',title:'同じ色で影と光を描き分ける',
    summary:'上に重ねる色が同じでも、「乗算」なら影に、「加算（発光）」なら光になります。',
    entry:{compact:'右下の '+icon('layers')+' レイヤー → '+icon('plus')+' 追加',wide:'左の '+icon('layers')+' レイヤー → '+icon('plus')+' 追加'},
    details:'作例では、図形の上にオレンジの帯を不透明度72%で重ねています。',
    steps:[
      'レイヤーを開き、元の絵を選んで下の「＋」を押します。',
      '追加した上のレイヤーに色を塗り、もう一度レイヤーを開きます。',
      '上のレイヤーを選んで、合成モードの「通常」を押します。「乗算」を選び「適用」を押します。',
      '同じ場所で「加算（発光）」や「オーバーレイ」に変え、下の絵の見え方を比べます。',
    ],
  },
  {
    id:'TIP-110',kicker:'効果の順序',title:'縁取りとぼかしの順番を変える',
    summary:'先にぼかすと縁がくっきり残り、先に縁取ると縁まで柔らかくなります。',
    entry:effectEntry,details:'絵があるレイヤーを選びます。道具が下にあるときは、ペン先などの道具ボタンから一覧を開きます。',
    steps:[
      '半分が黒い丸の「効果」を押します。'+filters,
      '「ぼかし・画質」の「ガウスぼかし」を選びます。縁の外までぼかすには「精密設定」で「元の透明度を保つ」をオフにします。',
      '調整画面に左矢印があれば押して戻り、「＋ 効果を追加」から「縁取り」を選びます。',
      '一覧の上下の矢印で順番を入れ替えます。一部分だけぼかすには、先に範囲を選び、ぼかしの設定で「現在の選択範囲をこの効果に固定」を押します。',
    ],
  },
  {
    id:'TIP-123',kicker:'レンズぼかし',title:'手前と奥でピントを変える',
    summary:'手前の花、船、奥の灯台のうち、見せたい場所だけをくっきり残せます。',
    entry:effectEntry,details:'風景のレイヤーを選びます。道具が下にあるときは、ペン先などの道具ボタンから一覧を開きます。',
    steps:[
      '半分が黒い丸の「効果」を押します。'+filters,
      '「ぼかし・画質」の「レンズぼかし」を選びます。',
      '深度画像を指定せず「焦点の位置・深度」を動かします。作例では84%で手前の花、60%で船、18%で灯台にピントが合います。',
      '「精密設定」で絞りの辺数を６から３に変えると、光のぼけ方を比べられます。',
    ],
  },
].map(tip=>({...tip,art:'video'} as const));

type Tip={
 id:string;kicker:string;title:string;summary:string;art:'video';category:string;weight:number;
 details:string;steps:string[];wideSteps?:string[];entry:{wide:string;compact?:string};
};
const rows=tipIndex as [string,string,string,string,string,string,string[],number][];
const extras:Tip[]=rows.map(([id,kicker,title,category,wide,compact,steps,weight])=>({
  id,kicker,title,category,art:'video',summary:title,steps,weight,
  details:'操作位置を拡大し、後半は図で説明しています。',
  entry:compact?{wide,compact}:{wide}
}));
export const videoTips:Tip[]=[
  ...pilots.map(p=>({...p,weight:2,category:({ 'TIP-002':'レイヤー','TIP-003':'ブラシ','TIP-006':'塗り','TIP-059':'レイヤー・合成' } as Record<string,string>)[p.id]??'画像効果・仕上げ'})),
  ...extras
].sort((a,b)=>a.id.localeCompare(b.id));
// Editorial priority only affects discovery. The list and manual arrows stay ordered.
export function nextHomeTip(){
  const key='illustro-adaptive-workspace.tips.recent';
  let recent:string[]=[];
  try{
    const raw:unknown=JSON.parse(localStorage.getItem(key)??'[]');
    if(Array.isArray(raw))recent=raw.filter(x=>typeof x==='string').slice(-20);
  }catch{/* Private browsing can disable storage. */}
  const pool=videoTips.flatMap((tip,i)=>recent.includes(tip.id)?[]:Array<number>(tip.weight).fill(i));
  const index=pool[Math.floor(Math.random()*pool.length)]??0;
  try{localStorage.setItem(key,JSON.stringify([...recent.slice(-19),videoTips[index]!.id]));}catch{/* Optional. */}
  return index;
}
const aliases:Record<string,string>={canvas:'TIP-144',taper:'TIP-018',layers:'TIP-049',eraser:'TIP-014',save:'TIP-169'};
export const tipIndexFor=(key:string)=>videoTips.findIndex(t=>t.id===(aliases[key]??key));

export function showTipEntry(node:HTMLElement,tip:typeof videoTips[number]){
  const {wide,compact}=tip.entry;
  const route=document.createElement('strong');
  route.className='ih-tip-entry';
  // Only pilot routes contain inline icons. Recorded labels are plain text.
  const write=(el:HTMLElement,text:string)=>{
    if(pilots.some(p=>p.id===tip.id))el.innerHTML=text;
    else el.textContent=text;
  };
  if(compact){
    for(const text of [wide,compact]){const span=document.createElement('span');write(span,text);route.append(span);}
  }else write(route,wide);
  node.replaceChildren(route);
}

export function tipPlayer(home:HTMLElement,detail:HTMLElement,compact:MediaQueryList){
  const video=document.createElement('video');
  video.muted=true;
  video.loop=true;
  video.playsInline=true;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const setSource=(id:string)=>{
    const base='./tips/'+id+(compact.matches?'':'-wide');
    const version=pilots.some(t=>t.id===id)?(compact.matches?'?v=5':'?v=6'):'?v=7';
    const src=base+'.mp4'+version;
    if(video.getAttribute('src')===src)return;
    video.dataset.tip=id;
    video.poster=base+'.webp'+version;
    video.src=src;
  };
  const autoplay=()=>{
    if(!reduced.matches)void video.play().catch(()=>{/* Native controls remain available in details. */});
  };
  const switchLayout=()=>{
    const id=video.dataset.tip;
    if(!id)return;
    // The two introductions have different steps. Start at the new first frame.
    const resume=!video.paused;
    setSource(id);
    if(resume)autoplay();
  };
  // Keep the poster visible if the selected movie has not been cached offline.
  video.addEventListener('error',()=>{video.controls=false;});
  video.addEventListener('loadedmetadata',()=>{video.controls=video.parentElement===detail;});
  return (screen:string,tip:{art:string;id:string;title:string;summary:string})=>{
    const target=screen==='feature'?detail:screen==='home'&&!home.closest('[hidden]')?home:null;
    if(!target||tip.art!=='video'){
      if(video.parentElement){
        compact.removeEventListener('change',switchLayout);
        video.pause();
        video.remove();
        delete video.dataset.tip;
        video.removeAttribute('src');
        video.load();
      }
      return;
    }
    if(video.parentElement===target&&video.dataset.tip===tip.id)return;
    video.controls=target===detail;
    video.setAttribute('aria-label',tip.title);
    video.setAttribute('aria-description',tip.summary);
    if(!video.parentElement)compact.addEventListener('change',switchLayout);
    setSource(tip.id);
    if(target===detail&&video.parentElement===home&&video.currentTime>0)video.currentTime=0;
    target.prepend(video);
    autoplay();
  };
}
