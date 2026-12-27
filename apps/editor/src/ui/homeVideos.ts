export const videoTips = [
  {id:'TIP-002',kicker:'絵からレイヤーを選ぶ',title:'絵から直接レイヤーを選ぶ',summary:'描きたい部分を長押しすると、そこに重なるレイヤーを探せます。',details:'葉っぱと顔が重なる場所では、両方が候補に出ます。',steps:['指での描画をオフにします。','たぬきの頭の葉っぱを長押しし、「葉っぱ」を選んで「描画先に選ぶ」を押します。','顔も同じように長押しすると、描画先を切り替えられます。']},
  {id:'TIP-003',kicker:'この一筆',title:'直前の一筆を直す',summary:'線の形を残したまま、色や濃さを調整できます。',details:'マフラーに引いた白い線を黄色に変え、不透明度を50%にしてみましょう。',steps:['線を引いた直後に「この一筆」を開きます。','色と不透明度を変え、「この線に反映」を押します。','線だけを別に動かしたいときは、「その他」から「別レイヤーに分離」を選びます。']},
  {id:'TIP-006',kicker:'塗りつぶし',title:'花びらをまとめて塗る',summary:'タップ、横切り、囲いを使い分けて、塗る場所を指定できます。',details:'並んだ花びらには横切り、ひとまとまりの花には囲いが便利です。',steps:['塗りつぶしを選び、花びらを1枚タップします。','複数の花びらを横切るか、まとめて囲みます。']},
  {id:'TIP-059',kicker:'合成モード',title:'同じ色で影と光を描き分ける',summary:'乗算、加算（発光）、オーバーレイの違いを見比べられます。',details:'丸・四角・三角の上に、同じオレンジの帯を不透明度72%で重ねています。',steps:['絵の上にレイヤーを追加し、色を塗ります。','不透明度を固定したまま、上のレイヤーの合成モードを切り替えます。']},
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
      const base='./tips/'+tip.id;
      const version=['TIP-002','TIP-003','TIP-006'].includes(tip.id)?'?v=3':tip.id==='TIP-059'?'?v=2':'';
      video.poster=base+'.webp'+version;
      video.src=base+'.mp4'+version;
    }
    target.prepend(video);
    if(!reduced.matches)void video.play().catch(()=>{/* Native controls remain available in details. */});
  };
}
