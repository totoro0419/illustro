// 960×600, 30 fps. The artwork, gesture indicators and annotations are paths.
// Panels come from the current editor, cropped to the relevant controls.
(async files=>{
  const images={};
  for(const [key,src] of Object.entries(files)){
    const image=new Image();
    image.src=src;
    await image.decode();
    images[key]=image;
  }
  const modes=['multiply','linear-dodge','overlay'].map(mode=>blend(mode));
  const frame=init(960,600),g=ctx();
  const ink='#242444',accent='#515bd9',white='#ffffff';
  const progress=(t,start,duration)=>{
    const u=Math.min(1,Math.max(0,(t-start)/duration));
    return u*u*(3-2*u);
  };
  const text=(s,x,y,size=26,c=ink)=>{
    g.fillStyle=c;g.font='700 '+size+'px "Noto Sans CJK JP", sans-serif';
    g.textAlign='center';g.textBaseline='middle';
    g.fillText(s,x,y);
  };
  const label=(s,x,y,size=26,c=ink)=>{
    g.font='700 '+size+'px "Noto Sans CJK JP", sans-serif';
    const w=Math.ceil(g.measureText(s).width)+46;
    g.fillStyle=c;g.beginPath();g.roundRect(x-w/2,y-26,w,52,26);g.fill();
    text(s,x,y+1,size,white);
  };
  const finger=(x,y,p=0)=>{
    g.save();
    g.translate(x,y);
    g.beginPath();g.arc(0,0,26,0,2*Math.PI);g.fillStyle='#ffffff55';g.fill();
    g.lineWidth=7;g.strokeStyle='#23233b99';g.stroke();
    g.lineWidth=3;g.strokeStyle=white;g.stroke();
    dot(0,0,6,ink);dot(0,0,4.5,white);
    if(p){
      g.beginPath();g.arc(0,0,33,-Math.PI/2,2*Math.PI*p-Math.PI/2);
      g.lineWidth=4;g.strokeStyle='#38d9cf';g.stroke();
    }
    g.restore();
  };
  function tap(t,start,x,y){
    if(t>=start&&t<start+.38)finger(x,y,progress(t,start,.32));
  }
  function panel(name,top,bottom,y,w=320){
    const img=images[name];
    g.drawImage(img,0,top,img.width,bottom-top,780-w/2,y,w,(bottom-top)*w/img.width);
  }
  function isolate(layer,t){
    // After accepting a layer, dim the rest of the drawing briefly.
    g.save();
    g.globalAlpha=progress(t,2.48,.22)*(1-progress(t,3.4,.35));
    g.fillStyle='#fff9e4b5';g.fillRect(0,0,600,600);
    g.drawImage(layer,0,0);
    if(layer===face){g.globalAlpha*=.42;g.drawImage(scarf,0,0);g.drawImage(leaf,0,0)}
    g.restore();
  }
  function pick(t){
    const u=t%3.8,first=t<3.8,title=first?'葉っぱ':'顔';
    g.drawImage(poster,0,0);
    text('指描画 OFF',780,59,22,accent);
    if(u<1.26){
      label('絵を長押し',780,267);
      text(title,780,340,30);
      if(u>.32)finger(first?296:345,first?108:245,progress(u,.37,.72));
    }else{
      text('この場所に重なるレイヤー',780,133,23);
      panel(first?'pickLeaf':'pickFace',126,first?409:364,163,350);
      tap(u,2.08,842,first?401:350);
      if(u>=2.48){
        isolate(first?leaf:face,u);
        label(title+'を選択',780,536,25,accent);
      }
    }
  }
  function stroke(t){
    const j=progress(t,.36,1.08);
    const x=151+256*j,y=354+118*j*(1-j);
    g.drawImage(images.before,0,0,600,600);
    if(t>=.36){
      g.save();
      g.beginPath();g.rect(0,0,j<1?x+3:600,600);g.clip();
      g.drawImage(t>=6.82?images.final:images.white,0,0,600,600);
      g.restore();
      if(j<1)finger(x,y);
    }
    if(t<1.6){
      label('一筆描く',780,273);text('マフラーの模様',780,344,25);
    }else if(t<2.5){
      panel('stroke',0,442,38);
      tap(t,2.12,649,402);
    }else if(t<4.65){
      const key=t<3.02?'picker':t<3.68?'hue':'chosen';
      panel(key,0,118,23);panel(key,281,574,169);
      if(t>2.7&&t<3.23)finger(682+24*progress(t,2.7,.32),487);
      tap(t,3.41,869,240);
      tap(t,4.27,649,201);
      label('色を変える',780,552,24,accent);
    }else if(t<6.82){
      panel(t<5.64?'gold':'thin',0,273,18);
      panel(t<5.64?'gold':'thin',t<5.64?335:411,t<5.64?442:517,348);
      if(t>4.96&&t<5.86)finger(877-96*progress(t,4.96,.68),320);
      label('不透明度を下げる',780,541,24,accent);
      tap(t,6.44,836,439);
    }else if(t<7.92){
      panel('style',0,442,38);
      tap(t,7.54,671,459);
    }else{
      panel('more',0,112,24);panel('more',330,574,162);
      tap(t,8.53,783,230);
      if(t>8.91)label('別レイヤーに分離',780,533,24,accent);
    }
  }
  function compare(t){
    g.fillStyle='#faf8f3';g.fillRect(0,0,960,600);
    dot(288,56,15,'#ffad4a');
    text('同じ色・不透明度 72% で比較',505,56,26);
    for(let i=0;i<3;i++){
      const left=i*320,x=left+160,u=t-.46-i*1.6;
      g.drawImage(blocks,left+6,105,308,370);
      const h=370*progress(u,.22,1.05);
      if(h>0){
        g.save();g.beginPath();g.rect(left,105,320,h);g.clip();
        g.drawImage(modes[i],left+6,105,308,370);g.restore();
      }
      label(['乗算','加算（発光）','オーバーレイ'][i],x,534,26,u>0?accent:ink);
    }
  }
  window.tipFrame=([id,n,count,format])=>{
    g.fillStyle=white;g.fillRect(0,0,960,600);
    const draw=({2:pick,3:stroke,59:compare})[id];
    draw(n/30);
    if(n>count-11){
      const saved=g.getImageData(0,0,960,600);
      g.fillStyle=white;g.fillRect(0,0,960,600);
      draw(0);
      const first=g.getImageData(0,0,960,600),a=progress(n,count-11,10);
      for(let i=0;i<saved.data.length;i++)saved.data[i]+=(first.data[i]-saved.data[i])*a;
      g.putImageData(saved,0,0);
    }
    return frame.toDataURL(format,.96).split(',')[1];
  };
})
