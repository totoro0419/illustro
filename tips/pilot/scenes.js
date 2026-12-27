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
  // Anchor the arrow at the hotspot so clicking never moves the target.
  const arrow=new Path2D('M0 0 L4 43 L14 33 L23 52 L33 47 L23 29 L38 28 Z');
  function pointer(x,y,press,alpha=1){
    if(alpha<=0)return;
    g.save();
    g.translate(x,y);
    const scale=1-.32*press;
    g.scale(scale,scale);
    g.globalAlpha=alpha;
    g.lineJoin='round';
    g.lineWidth=4;
    g.strokeStyle=white;
    g.fillStyle='#222536';
    g.shadowColor='#12142860';
    g.shadowOffsetY=2;
    g.shadowBlur=4;
    g.stroke(arrow);
    g.shadowColor='transparent';
    g.fill(arrow);
    g.restore();
  }
  // Each gesture contains a press time, a release time and a fixed point
  // or a path parameterized over just the interval of contact.
  function gestures(t,actions){
    let prev;
    for(const [down,up,path] of actions){
      const at=u=>typeof path==='function'?path(u):path;
      if(t<down){
        const [x,y]=at(0);
        if(!prev){
          pointer(x,y,0,progress(t,down-.26,.13));
        }else{
          const [last,px,py]=prev;
          const u=progress(t,last+.11,Math.max(.01,down-last-.18));
          const arc=Math.min(24,Math.hypot(x-px,y-py)*.07);
          pointer(px+(x-px)*u,py+(y-py)*u-arc*Math.sin(u*Math.PI),1-progress(t,last,.11));
        }
        return;
      }
      if(t<up){
        pointer(...at(progress(t,down,up-down)),progress(t,down,.09));
        return;
      }
      prev=[up,...at(1)];
    }
    const [up,x,y]=prev;
    pointer(x,y,1-progress(t,up,.12),1-progress(t,up+.18,.13));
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
      label('指で長押し',780,267);
      text(title,780,340,30);
    }else{
      text('この場所に重なるレイヤー',780,133,23);
      panel(first?'pickLeaf':'pickFace',126,first?409:364,163,350);
      if(u>=2.48){
        isolate(first?leaf:face,u);
        label(title+'を選択',780,536,25,accent);
      }
    }
    gestures(u,[
      [.36,1.10,first?[296,108]:[345,245]],
      [2.18,2.43,[842,first?401:350]],
    ]);
  }
  function stroke(t){
    const line=u=>[151+256*u,354+118*u*(1-u)];
    const j=progress(t,.36,1.08),[x]=line(j);
    g.drawImage(images.before,0,0,600,600);
    if(t>=.36){
      g.save();
      g.beginPath();g.rect(0,0,j<1?x+3:600,600);g.clip();
      g.drawImage(t>=6.82?images.final:images.white,0,0,600,600);
      g.restore();
    }
    if(t<1.6){
      label('一筆描く',780,273);text('マフラーの模様',780,344,25);
    }else if(t<2.5){
      panel('stroke',0,442,38);
    }else if(t<4.65){
      const key=t<3.02?'picker':t<3.68?'hue':'chosen';
      panel(key,0,118,23);panel(key,281,574,169);
      label('色を変える',780,552,24,accent);
    }else if(t<6.82){
      panel(t<5.64?'gold':'thin',0,273,18);
      panel(t<5.64?'gold':'thin',t<5.64?335:411,t<5.64?442:517,348);
      label('不透明度を下げる',780,541,24,accent);
    }else if(t<7.92){
      panel('style',0,442,38);
    }else{
      panel('more',0,112,24);panel('more',330,574,162);
      if(t>8.91)label('別レイヤーに分離',780,533,24,accent);
    }
    gestures(t,[
      [.36,1.44,line],
      [2.19,2.45,[649,402]],
      [2.75,3.02,u=>[682+24*u,487]],
      [3.46,3.68,[869,240]],
      [4.32,4.58,[649,201]],
      [4.96,5.64,u=>[877-96*u,320]],
      [6.5,6.76,[836,439]],
      [7.6,7.86,[671,459]],
      [8.58,8.85,[783,230]],
    ]);
  }
  function fill(t){
    g.fillStyle='#f8f6f1';g.fillRect(0,0,960,600);
    const cross=u=>[392+176*u,243];
    const loop=u=>[800+130*Math.sin(2*Math.PI*u),292-137*Math.cos(2*Math.PI*u)];
    const actions=[[.68,.93,[160,214]],[2.38,3.54,cross],[4.33,5.77,loop]];
    for(let i=0;i<3;i++){
      const left=320*i,x=left+160,[down,up,at]=actions[i];
      g.fillStyle=white;g.beginPath();g.roundRect(left+7,66,306,463,28);g.fill();
      g.drawImage(images[t>=up?'fill'+i:'blank'],left+9,141,302,302);
      if(i>0&&t>=down&&t<up){
        const u=progress(t,down,up-down);
        g.lineWidth=4;g.strokeStyle=i===1?'#f7b535':'#ff4081';
        g.beginPath();g.moveTo(...at(0));
        for(let j=1;j<=96;j++)g.lineTo(...at(j/96*u));
        g.stroke();
      }
      const local=t-.4-1.95*i;
      label(['タップ','横切り','囲い'][i],x,478,26,(local>=0&&local<1.95)||t>6.18?accent:ink);
    }
    gestures(t,actions);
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
    const draw=({2:pick,3:stroke,6:fill,59:compare})[id];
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
