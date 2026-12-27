// The right side is a magnified part of the real 390 x 830 editor.
// Each crop and its pointer use the same screen coordinates, in CSS pixels.
(async files=>{
  const images={};
  for(const [name,src] of Object.entries(files)){
    const img=new Image();
    img.src=src;
    await img.decode();
    images[name]=img;
  }
  const canvas=document.createElement('canvas');
  canvas.width=960;canvas.height=600;
  const g=canvas.getContext('2d'),ink='#242444',accent='#5056ce';
  const ease=(t,s,d)=>{
    const u=Math.min(1,Math.max(0,(t-s)/d));
    return u*u*(3-2*u);
  };
  const click=tipGestures(g,ease);
  const title=(str,x,y,size,color=ink)=>{
    g.fillStyle=color;
    g.font='700 '+size+'px "Noto Sans CJK JP",sans-serif';
    g.textAlign='center';g.textBaseline='middle';
    if(g.measureText(str).width>(size>34?905:562))throw new Error('Label too long: '+str);
    g.fillText(str,x,y);
  };
  const crop=(src,box,x,y,w,h)=>{
    const [u,v,a,b]=box;
    g.drawImage(images[src],u,v,a,b,x,y,w,h);
  };
  // Caption, UI capture, crop, target, duration. A check never simulates a tap.
  const shelf=['スマホは下のペン先を押す','start',[70,713,258,115],[174,794],1.5];
  const effects=[
    shelf,
    ['一覧の「効果」を押す','tools',[195,601,185,153],[226,687],1.3],
    ['「レイヤーのフィルター」を開く','effects',[9,262,280,146],[102,340],1.5],
    ['「種類を選ぶ」を押す','filters',[13,300,319,123],[172,392],1.3],
  ];
  const clips={
    2:['絵を長押しして、描くレイヤーを選ぶ','settings','指で長押しするための設定',[
      ['右上の歯車を押す','start',[173,0,217,56],[354,29],1.4],
      ['「ペン・指の設定」を開く','settings',[16,421,240,123],[90,495],1.45],
      ['「指で描く」をオフにする','finger',[20,469,199,80],[42,533],1.35],
      ['チェックが外れたら…','off',[20,469,199,80],null,.75],
      ['× で設定を閉じる','off',[172,279,218,60],[357,305],1.2],
    ]],
    3:['描いた線の色と濃さを変える','editStroke','線を引いた直後に表示',[
      ['ブラシで線を１本引く','start',[38,713,227,115],null,1.8],
      ['下の「この一筆」を押す','stroke',[181,714,208,51],[351,742],1.9],
    ]],
    6:['バケツで花びらをまとめて塗る','smartFill','左に道具がある場合は、バケツを押す',[
      shelf,
      ['一覧の「塗り」を押す','tools',[194,471,184,127],[227,536],1.5],
      ['下の塗り方は「自動」のまま','fill',[0,713,229,114],[59,741],1.6,true],
    ]],
    59:['同じ色を重ねて、影と光を描き分ける','layers','左に道具がある場合は、レイヤーを開く',[
      ['右下のレイヤーを開く','start',[145,713,245,115],[355,794],1.4],
      ['＋ で上にレイヤーを追加','layer',[5,706,247,123],[39,739],1.4],
      ['上のレイヤーに色を重ねる','upper',[11,425,227,123],null,1.65],
      ['レイヤーを開き「通常」を押す','upper',[0,280,245,145],[97,362],1.5],
      ['重ね方を選ぶ','blend',[14,456,233,145],[103,538],1.4],
      ['「適用」を押す','apply',[133,646,247,115],[286,729],1.25],
    ]],
    110:['効果の順番で、縁のぼけ方を変える','effects','左に道具がある場合は、「効果」を押す',[
      ...effects,
      ['「ガウスぼかし」を選ぶ','types',[12,319,252,155],[121,390],1.5],
      ['左矢印で一覧へ戻る','gauss',[0,253,223,102],[28,291],1.2],
      ['「＋ 効果を追加」を押す','again',[10,425,255,96],[105,503],1.3],
      ['下へ進み「縁取り」を選ぶ','outline',[13,428,252,168],[121,512],1.4],
      ['一覧の矢印で順番を変える','order',[8,414,250,125],[180,455],1.55],
    ]],
    123:['海の手前と奥でピントを変える','effects','左に道具がある場合は、「効果」を押す',[
      ...effects,
      ['「レンズぼかし」を選ぶ','types',[12,533,252,155],[121,614],1.5],
    ]],
  };
  function artwork(id,t){
    g.save();
    g.translate(28,136);
    g.beginPath();g.roundRect(0,0,360,360,16);g.clip();
    g.fillStyle='#fff';g.fillRect(0,0,360,360);
    if(id===2)g.drawImage(poster,0,0,360,360);
    if(id===3){
      g.drawImage(images.before,0,0,360,360);
      const width=(151+256*ease(t,.44,1.04))*.6;
      g.save();
      g.beginPath();g.rect(0,0,t<.44?0:width+4,360);g.clip();
      g.drawImage(images.white,0,0,360,360);
      g.restore();
      click(t,[[.44,1.48,u=>[.6*(151+256*u),.6*(354+118*u*(1-u))]]]);
    }
    if(id===6)g.drawImage(images.fill2,0,0,360,360);
    if(id===59){
      crop('base59',[6,105,308,370],30,0,300,360);
      g.save();
      g.beginPath();g.rect(0,0,360,360*ease(t,2.9,1.32));g.clip();
      crop('art59',[6,105,308,370],30,0,300,360);
      g.restore();
    }
    if(id===110)crop('art110',[40,92,400,400],0,0,360,360);
    if(id===123)crop('art123',[87,0,600,600],0,0,360,360);
    g.restore();
  }
  window.entryFrame=([id,n,format])=>{
    const [heading,symbol,note,steps]=clips[id],t=n/30;
    const span=steps.reduce((sum,step)=>sum+step[4],0);
    if(n<0)return Math.round(span*30);
    g.fillStyle='#faf8f3';g.fillRect(0,0,960,600);
    title(heading,480,62,42);
    artwork(id,t);
    let i=0,s=0;
    while(i<steps.length-1&&t+1e-5>=s+steps[i][4])s+=steps[i++][4];
    const [caption,key,[x,y,w,h],at,d,inspect]=steps[i];
    const cx=673,cy=337,scale=Math.min(509/w,263/h);
    const left=cx-w*scale/2,top=cy-h*scale/2;
    title(caption,cx,154,32);
    g.save();
    g.beginPath();g.roundRect(left,top,w*scale,h*scale,10);g.clip();
    crop(key,[2*x,2*y,2*w,2*h],left,top,w*scale,h*scale);
    g.restore();
    g.lineWidth=1.5;g.strokeStyle='#dddde2';g.stroke();
    const local=t-s;
    if(at){
      const target=[left+(at[0]-x)*scale,top+(at[1]-y)*scale];
      const tw=inspect?171:key==="order"?33:Math.max(66,scale*38);
      g.lineWidth=3;g.strokeStyle=accent;
      if(inspect||["start","tools","stroke","gauss","layer","upper","order","off"].includes(key)){
        g.beginPath();g.roundRect(target[0]-tw/2,target[1]-34,tw,68,9);g.stroke();
      }
      if(!inspect){
        const moment=local<.43?local+d-.88:Math.max(local,d-.45);
        click(moment,[[d-.34,d-.10,[target[0]+10,target[1]+9]]]);
      }
    }
    const u=560;
    g.drawImage(images['svg-'+symbol],32,u-22,44,44);
    g.font='700 26px "Noto Sans CJK JP",sans-serif';
    title(note,90+g.measureText(note).width/2,u,26,'#484861');
    for(let j=0;j<steps.length;j++){
      g.fillStyle=i===j?accent:'#d1d1db';
      g.beginPath();g.roundRect(cx+(j-steps.length/2)*44+4,489,36,6,3);g.fill();
    }
    return canvas.toDataURL(format,.94).split(',')[1];
  };
})
