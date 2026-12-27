export const videoTips = [
  {id:'TIP-002',kicker:'レイヤーを長押しで選ぶ',title:'絵から直接レイヤーを選ぶ',summary:'描きたい部分を長押しすると、そこに重なるレイヤーを探せます。',details:'髪や顔を別々のレイヤーに描いたときに便利です。',steps:['指での描画をオフにします。','絵の上を指で長押しし、候補から描画先を選びます。']},
  {id:'TIP-003',kicker:'この一筆',title:'直前の一筆を直す',summary:'線の形を残したまま、色や濃さを調整できます。',details:'あとで線だけを動かしたいときは、別のレイヤーに分けておきます。',steps:['線を引いた直後に「この一筆」を開きます。','色と濃さを変えて確定し、必要に応じて一筆を分離します。']},
  {id:'TIP-006',kicker:'塗りつぶし',title:'花びらをまとめて塗る',summary:'タップ、横切り、囲いを使い分けて、塗る場所を指定できます。',details:'並んだ花びらには横切り、ひとまとまりの花には囲いが便利です。',steps:['塗りつぶしを選び、花びらを1枚タップします。','複数の花びらを横切るか、まとめて囲みます。']},
  {id:'TIP-059',kicker:'合成モード',title:'同じ色で影と光を描き分ける',summary:'乗算、加算（発光）、オーバーレイの違いを見比べられます。',details:'下の絵と重ねる色をそろえると、明るさや色の変化が分かります。',steps:['絵の上にレイヤーを追加し、色を塗ります。','不透明度を固定したまま、上のレイヤーの合成モードを切り替えます。']},
  {id:'TIP-110',kicker:'効果の順序',title:'縁取りとぼかしの順序を変える',summary:'どちらを先にかけるかで、輪郭のくっきり感が変わります。',details:'縁まで柔らかくしたいときは、縁取りの後にぼかします。',steps:['縁取りとぼかしを追加し、順序を入れ替えて比べます。','ぼかしの強さを調整し、マスクで効果をかける範囲を絞ります。']},
  {id:'TIP-123',kicker:'レンズぼかし',title:'手前と奥でピントを変える',summary:'焦点の位置をずらして、絵の中で視線を集める場所を変えられます。',details:'この例では奥行き画像を使わず、上下の位置でピントを調整しています。',steps:['レンズぼかしを選び、焦点を上下に動かします。','絞りの形を変えて、明るい点のぼけ方を見比べます。']},
].map(tip=>({...tip,art:'video'} as const));

export function tipPlayer(home:HTMLElement,detail:HTMLElement){
  const video=document.createElement('video');
  video.muted=true;
  video.loop=true;
  video.playsInline=true;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  return (screen:string,tip:{art:string;id:string;title:string})=>{
    const target=screen==='feature'?detail:screen==='home'&&!home.closest('[hidden]')?home:null;
    if(!target||tip.art!=='video'){
      if(video.parentElement){
        video.pause();
        video.remove();
        video.removeAttribute('src');
        video.load();
      }
      return;
    }
    if(video.parentElement===target&&video.dataset.tip===tip.id)return;
    video.controls=target===detail;
    video.setAttribute('aria-label',tip.title);
    if(video.dataset.tip!==tip.id||!video.hasAttribute('src')){
      video.dataset.tip=tip.id;
      video.poster='./tips/'+tip.id+'.webp';
      video.src='./tips/'+tip.id+'.mp4';
    }
    target.prepend(video);
    if(!reduced.matches)void video.play().catch(()=>{/* Native controls remain available in details. */});
  };
}
