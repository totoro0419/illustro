// The six original studies. Coordinates are in a 960 × 600 view, time in seconds.
// Every frame is a pure projection of time. Seeking never replays a command.
const ink='#242444',accent='#515bd9',paper='#f8f6f1',white='#fff',aqua='#64ece3';
const lengths={2:7.6,3:8.6,6:7.4,59:7.4,110:11,123:9};
export function duration(id){ return lengths[id] }

function ease(t,start,span){
  const u=Math.min(1,Math.max(0,(t-start)/span));
  return u*u*(3-2*u);
}
function rect(g,x,y,w,h,c,r=0){
  g.fillStyle=c;
  if(!r){g.fillRect(x,y,w,h);return}
  g.beginPath();g.roundRect(x,y,w,h,r);g.fill();
}
function dot(g,x,y,r,c,h=r){
  g.fillStyle=c;g.beginPath();g.ellipse(x,y,r,h,0,0,2*Math.PI);g.fill();
}
function text(g,s,x,y,size=26,c=ink){
  g.fillStyle=c;g.font='700 '+size+'px "Noto Sans CJK JP", sans-serif';
  g.textAlign='center';g.textBaseline='middle';g.fillText(s,x,y);
}
function label(g,s,x,y,c=ink,size=26,fg=white){
  g.font='700 '+size+'px "Noto Sans CJK JP", sans-serif';
  const w=Math.ceil(g.measureText(s).width)+46;
  rect(g,x-w/2,y-26,w,52,c,26);text(g,s,x,y,size,fg);
}
function track(g,x,y,w,value,c=accent){
  rect(g,x,y-4,w,8,'#dfe2ed',4);
  if(value>0)rect(g,x,y-4,w*value,8,c,4);
  dot(g,x+w*value,y,13,c);
}

// Cache the flat shapes from the pilot's art.js in this lesson's closure only.
function tanuki(){
  let g;
  function init(){
    const c=document.createElement('canvas');c.width=c.height=600;
    g=c.getContext('2d');g.lineJoin=g.lineCap='round';
    return c;
  }
  const pi=Math.PI;
  function path(d,f,s,w=4){let p=new Path2D(d);if(f){g.fillStyle=f;g.fill(p)}if(s){g.lineWidth=w;g.strokeStyle=s;g.stroke(p)}}
  function dot(x,y,r,f,h=r){g.fillStyle=f;g.beginPath();g.ellipse(x,y,r,h,0,0,2*pi);g.fill()}
  function star(x,y,r,f,n=4){g.save();g.translate(x,y);let d='';for(let i=0;i<n*2;i++){let a=pi*i/n,r1=i%2?r*.36:r;d+=(i?'L':'M')+r1*Math.sin(a)+' '+(-r1*Math.cos(a))}path(d+'Z',f);g.restore()}
  // All coordinates are in the 600 x 600 document. Keep the leaf, face and
  // scarf isolated so the long-press and brush examples use actual layers.
  const cocoa='#4a302a',fur='#c48249',shade='#a55b35',belly='#fff3d0',
    mask='#693e2c',scarfInk='#096968',scarfTeal='#14968d';
  function oval(x,y,w,h,a,color){
    g.save();g.translate(x,y);g.rotate(a);dot(0,0,w,color,h);g.restore();
  }
  function band(d,f,width){path(d,null,f,width)}
  const bg=init();
  g.fillStyle='#fff6e6';g.fillRect(0,0,600,600);
  dot(300,299,248,'#ffe2ac');
  dot(309,531,214,'#f3d7b3',22);
  for(const [x,y,r] of [[85,140,12],[80,371,20],[423,61,11],[532,234,21],[500,105,8],[150,95,6]]){
    star(x,y,r,r>15?'#fffaf2':'#f5aa45');
  }
  const body=init();
  // Curved tail with three flat bands, tucked behind the body.
  g.save();g.translate(445,436);g.rotate(.82);
  dot(0,0,64,mask,126);g.clip();
  for(const y of [-70,14,98])band('M-70 '+y+' Q-3 '+(y+33)+' 70 '+y,fur,49);
  g.restore();
  oval(279,427,136,112,0,shade);
  oval(279,421,135,108,0,fur);
  dot(279,462,86,belly,67);
  for(const side of [-1,1]){
    oval(279+side*78,511,51,31,-side*.20,cocoa);
    oval(279+side*97,431,26,40,side*.47,mask);
  }
  const face=init();
  for(const side of [-1,1]){
    dot(279+side*124,159,57,cocoa);
    dot(279+side*124,159,35,'#e39a6b');
  }
  dot(279,250,180,fur,147);
  dot(279,277,186,fur,121);
  dot(279,310,181,belly,85);
  for(const side of [-1,1]){
    const x=279+side*77;
    oval(x,249,78,57,side*.44,mask);
    dot(279+side*65,242,15,'#271f20',21);
    dot(275+side*65,235,5,'#fffcef');
    oval(279+side*69,176,19,7,side*.20,belly);
    dot(279+side*123,305,21,'#f49672',11);
  }
  dot(279,293,69,belly,47);
  path('M257 273 Q253 257 279 257 Q305 257 301 273 Q295 290 279 290 Q263 290 257 273Z','#32211f');
  band('M279 285 V300 M251 297 Q264 314 279 299 Q294 314 307 297',cocoa,6);
  const scarf=init();
  band('M377 384 Q408 421 384 469',scarfInk,54);
  band('M374 386 Q402 424 381 470',scarfTeal,44);
  band('M367 437 L404 449',belly,8);
  const drape='M152 354 Q279 413 406 354';
  band('M152 362 Q279 421 406 362',scarfInk,59);
  band(drape,scarfTeal,58);
  const leaf=init();
  g.save();g.translate(266,113);g.rotate(-.31);
  path('M0 0 Q23 -85 150 -45 Q100 42 0 0','#57ab52');
  path('M0 0 Q68 -21 150 -45 Q100 42 0 0','#258655');
  band('M-19 0 Q-5 5 77 -21','#206e44',8);
  g.restore();
  const poster=init();
  for(const layer of [bg,body,face,scarf,leaf])g.drawImage(layer,0,0);
  return {poster,face,leaf,drape:new Path2D(drape)};
}

// Share the source geometry and layer assets between the unadorned
// canvas and the subsequent demonstration. Never paint the guide into the work.
function page(w,h,bg){
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  rect(canvas.getContext('2d'),0,0,w,h,bg);
  return canvas;
}
export function artwork(id,paint){
  return paint.art();
}

function pick(compact){
  const {poster,leaf,face}=tanuki();
  const paint=(g,t,gesture)=>{
    const first=t<3.8,u=t-(first?0:3.8),repeat=!first&&!compact;
    const names=first?['葉っぱ','顔','背景']:['顔','背景'];
    const up=compact?1.1:1,selectAt=first?406:350;
    rect(g,0,0,960,600,paper);
    g.drawImage(poster,0,0);
    if(u<up){
      label(g,compact?'指で長押し':'絵から層を選ぶ',780,264,repeat&&u<.47?accent:ink);
      text(g,names[0],780,341,30);
    }else if(u<2.48){
      rect(g,616,124,328,selectAt-68,white,22);
      text(g,'この場所に重なるレイヤー',780,166,23);
      names.forEach((name,i)=>{
        const y=226+56*i;
        rect(g,638,y-24,284,48,i===0?'#ededfc':'#f6f6f9',10);
        dot(g,663,y,11,i===0?accent:'#adb2c1');
        dot(g,663,y,8,white);
        if(i===0)dot(g,663,y,6,accent);
        text(g,name,780,y,24);
      });
      rect(g,640,selectAt-24,188,48,accent,12);
      text(g,'描画先に選ぶ',734,selectAt,24,white);
      text(g,'取消',880,selectAt,23);
    }else{
      // Briefly isolate the chosen part so the selection reads without prose.
      g.save();g.globalAlpha=ease(u,2.48,.2)*(1-ease(u,3.44,.34));
      rect(g,0,0,600,600,'#fff9e4c0');g.drawImage(first?leaf:face,0,0);g.restore();
      label(g,names[0],780,300,accent,30);
    }
    gesture(u,[
      ...(repeat?[[.19,.43,[780,264]]]:[]),
      [compact ? .36 : repeat ? .77 : .67,up,first?[296,108]:[345,245]],
      [1.53,1.76,[663,226]],[2.17,2.44,[734,selectAt]]
    ]);
  };
  paint.art=()=>poster;
  return paint;
}

function stroke(){
  const {poster,drape}=tanuki();
  // Preserve the scarf's exact curve in the stroke preview too.
  const actions=[
    [.49,.75,[661,212]],
    [1.22,1.7,u=>[650+32*u,450]],
    [2.14,2.38,[839,282]],
    [2.91,3.19,[661,212]],
    [3.72,4.68,u=>[904-124*u,310]],
    [5.22,5.49,[841,484]],
    [6.11,6.35,[692,385]],
    [6.95,7.23,[780,457]],
  ];
  const paint=(g,t,gesture)=>{
    const picker=t>=.75&&t<3.19,more=t>=6.35,chosen=t>=2.14;
    const color=chosen?'#f9ca44':white,alpha=1-.5*ease(t,3.72,.96);
    rect(g,0,0,960,600,paper);
    g.drawImage(poster,0,0);
    g.save();g.globalAlpha=alpha;g.strokeStyle=color;g.lineWidth=17;g.lineCap='round';g.stroke(drape);g.restore();
    rect(g,616,32,328,536,white,24);
    if(t>=7.44){
      // Keep the composite intact at left. Lift the detached layer out of a
      // smaller copy at right so even the silent final frame explains the edit.
      const lift=ease(t,7.44,.44);
      label(g,'取り出した一筆',780,85,accent,25);
      g.drawImage(poster,681,170+171*lift,198,198);
      g.save();
      g.translate(681,170-42*lift);g.scale(198/600,198/600);
      rect(g,0,0,600,600,'rgba(36,36,68,'+(.74*lift)+')',32);
      g.lineCap='round';g.strokeStyle=color;g.lineWidth=22;g.stroke(drape);
      g.restore();
      gesture(t,actions);
      return;
    }
    text(g,'この一筆',780,76,29);
    rect(g,634,103,292,70,'#dce2eb',12);
    g.save();g.globalAlpha=alpha;g.strokeStyle=color;g.lineWidth=17;g.lineCap='round';g.translate(501,-231);g.stroke(drape);g.restore();
    dot(g,661,212,25,'#bcc2cf');dot(g,661,212,22,color);
    if(picker){
      const hue=ease(t,1.22,.48);
      const shade=g.createLinearGradient(650,0,910,0);
      shade.addColorStop(0,white);shade.addColorStop(1,'hsl('+hue*45+',100%,50%)');
      const value=g.createLinearGradient(0,276,0,408);
      value.addColorStop(0,'#0000');value.addColorStop(1,'#000');
      rect(g,650,276,260,132,shade);rect(g,650,276,260,132,value);
      dot(g,chosen?839:650,chosen?282:276,12,ink);
      dot(g,chosen?839:650,chosen?282:276,9,color);
      const ramp=g.createLinearGradient(650,0,910,0);
      for(let i=0;i<=6;i++)ramp.addColorStop(i/6,'hsl('+i*60+',100%,50%)');
      rect(g,650,440,260,20,ramp,10);
      dot(g,650+hue*32,450,13,ink);dot(g,650+hue*32,450,9,white);
      text(g,'色相',780,503,23);
    }else{
      text(g,'不透明度',704,261,24);text(g,Math.round(alpha*100)+'%',866,261,25,accent);
      track(g,656,310,248,alpha);
      text(g,more?'▾ その他':'▸ その他',702,385,24);
      if(more){
        rect(g,643,428,274,56,t>=7.23?accent:'#eff0fa',12);
        text(g,'別レイヤーに分離',780,457,25,t>=7.23?white:ink);
      }else if(chosen&&t<5.49){
        text(g,'破棄',685,484,23);
        rect(g,758,456,166,56,accent,12);
        text(g,'この線に反映',841,484,23,white);
      }else text(g,'閉じる',780,484,23);
    }
    gesture(t,actions);
  };
  paint.art=()=>{
    poster.trace=u=>[(152+254*u)/600,(354+118*u*(1-u))/600];
    return poster;
  };
  return paint;
}

// A gesture selects a known set of petals. No pixel reads or region detection.
function petals(){
  // Adjacent petals share a radial edge, so the final petal cannot
  // paint over the first. Their inner ends sit behind the flower's face.
  const petal=new Path2D('M-31 -53.69L-74 -128.172C-108 -192 -67 -257 0 -257C67 -257 108 -192 74 -128.172L31 -53.69Z');
  const smile=new Path2D('M-10 12q10 12 20 0');
  function bloom(g,x,y,scale,colored){
    g.save();g.translate(x,y);g.scale(scale,scale);g.lineWidth=10;g.strokeStyle=ink;g.lineJoin='round';
    for(let j=0;j<6;j++){
      g.fillStyle=colored.includes(j)?'#ff695e':white;
      g.fill(petal);g.stroke(petal);g.rotate(Math.PI/3);
    }
    dot(g,0,0,68,ink);dot(g,0,0,58,'#ffbe4d');
    dot(g,-20,-9,6,ink,10);dot(g,20,-9,6,ink,10);
    g.lineWidth=5;g.lineCap='round';g.stroke(smile);g.restore();
  }
  const cross=u=>[392+176*u,243];
  const loop=u=>[800+130*Math.sin(2*Math.PI*u),292-137*Math.cos(2*Math.PI*u)];
  const actions=[[.68,.93,[160,214]],[2.38,3.54,cross],[4.33,5.77,loop]];
  const regions=[[0],[5,0,1],[0,1,2,3,4,5]];
  const paint=(g,t,gesture)=>{
    rect(g,0,0,960,600,paper);
    for(let i=0;i<3;i++){
      const left=320*i,x=left+160,[down,up,at]=actions[i];
      rect(g,left+7,66,306,463,white,28);
      bloom(g,x,292,.5,t>=up?regions[i]:[]);
      if(i>0&&t>=down&&t<up){
        const u=ease(t,down,up-down);
        g.lineWidth=4;g.strokeStyle=i===1?'#f7b535':'#ff4081';g.beginPath();
        if(i===1){g.moveTo(...at(0));g.lineTo(...at(u))}
        else g.ellipse(x,292,130,137,0,-Math.PI/2,2*Math.PI*u-Math.PI/2);
        g.stroke();
      }
      const local=t-.4-1.95*i;
      label(g,['タップ','横切り','囲い'][i],x,478,(local>=0&&local<1.95)||t>6.18?accent:ink);
    }
    gesture(t,actions);
  };
  paint.art=()=>{
    const c=page(600,600,white);
    bloom(c.getContext('2d'),300,300,1,[]);
    return c;
  };
  return paint;
}

// Premixed with the editor's encoded-space blend modes at authoring time.
// See full/bakePilot.py. Only these nine colours can occur under the stripe.
function compare(){
  const base=['#ef7851','#343866','#259d9b'];
  const palette=[
    ['#ef5c28','#342b32','#25794c'],
    ['#fff586','#ecb59b','#ddffd0'],
    ['#fb9739','#594647','#40b67d'],
  ];
  const triangle=new Path2D('M140 458 L262 158 L384 458Z');
  const stripe=new Path2D('M0 266L400 42V186L0 410Z M0 427L400 203V228L0 452Z');
  function shapes(g,colors){
    dot(g,200,122,102,colors[0]);
    rect(g,24,220,184,238,colors[1]);
    g.fillStyle=colors[2];g.fill(triangle);
  }
  const paint=(g,t)=>{
    rect(g,0,0,960,600,'#faf8f3');
    dot(g,366,56,15,'#ffad4a');text(g,'不透明度 72%',505,56);
    for(let i=0;i<3;i++){
      const left=i*320,x=left+160,u=t-.46-i*1.6;
      g.save();g.translate(left+6,105);g.scale(.77,.77);
      shapes(g,base);
      if(u>.22){
        g.beginPath();g.rect(0,0,400,480*ease(u,.22,1.05));g.clip();
        g.clip(stripe);shapes(g,palette[i]);
      }
      g.restore();
      label(g,['乗算','加算（発光）','オーバーレイ'][i],x,534,u>0?accent:ink);
    }
  };
  paint.art=()=>{
    const c=page(600,720,'#faf8f3'),g=c.getContext('2d');
    g.scale(1.5,1.5);shapes(g,base);
    return c;
  };
  return paint;
}

// Distinct, static artwork only. Vite resolves the selected URLs relative to
// the deployed app, and only a single open example retains decoded images.
async function load(names,width=600){
  return Promise.all(names.map(async name=>{
    const image=new Image();
    image.src=new URL(`./plates/pilot/${name}.webp`,import.meta.url).href;
    await image.decode();
    if(image.naturalWidth!==width||image.naturalHeight!==600)throw Error('Unexpected dimensions for '+name);
    return image;
  }));
}
async function order(){
  const [star,blurFirst,edgeFirst,soft,half]=await load(['star','blur-first','edge-first','soft','half']);
  const bg='#29244d';
  const paint=(g,t)=>{
    rect(g,0,0,960,600,bg);
    if(t<6.35){
      for(let n=0;n<2;n++){
        const x=240+480*n,u=ease(t,1+1.39*n,.75);
        g.drawImage(star,x-234,48,468,468);
        if(u>0){
          g.save();g.beginPath();g.rect(x-234,48,468,u*468);g.clip();
          rect(g,x-234,48,468,468,bg);
          g.drawImage(n===0?blurFirst:edgeFirst,x-234,48,468,468);g.restore();
        }
        text(g,n===0?'ぼかし → 縁取り':'縁取り → ぼかし',x,60,30,white);
        if(u===1)label(g,n===0?'縁がくっきり':'縁もぼける',x,533,aqua,26,ink);
      }
      rect(g,479,45,2,510,'#5d5880');
    }else{
      const n=Math.min(2,Math.floor((t-6.35)/1.55));
      g.drawImage([soft,half,edgeFirst][n],15,32,535,535);
      text(g,'縁取り → ぼかし',725,201,27,white);
      label(g,['ぼかしの強さ 30%','右半分だけぼかす','マスクを解除'][n],725,298,aqua,24,ink);
      text(g,['','強さ 100%','全体に適用'][n],725,384,23,white);
      if(n===1)rect(g,281,54,2,491,white);
    }
  };
  paint.art=()=>{
    const c=page(600,600,bg);c.getContext('2d').drawImage(star,0,0);return c;
  };
  return paint;
}

async function focus(){
  const [sea,flowers,boat,beacon,iris]=await load(['sea','flowers','boat','beacon','iris'],960);
  const change=(from,to)=>u=>[673+2.4*(from+(to-from)*u),93];
  const actions=[
    [1.23,2.48,change(84,60)],[3.4,4.85,change(60,18)],[5.72,6.9,change(18,60)],
    [7.4,7.65,[857,72]],
  ];
  const paint=(g,t,gesture)=>{
    const v=84-24*ease(t,1.23,1.25)-42*ease(t,3.4,1.45)+42*ease(t,5.72,1.18);
    if(t>=7.65)g.drawImage(iris,0,0);
    else{
      g.drawImage(boat,0,0);
      if(v!==60){
        g.save();g.globalAlpha=v>60?(v-60)/24:(60-v)/42;
        g.drawImage(v>60?flowers:beacon,0,0);g.restore();
      }
    }
    if(t<.55){
      g.save();g.globalAlpha=1-ease(t,0,.55);g.drawImage(sea,0,0);g.restore();
    }
    const x=265+287*ease(v,18,42)-285*ease(v,60,24),y=6*v;
    g.beginPath();
    for(const dx of [-1,1])for(const dy of [-1,1]){
      g.moveTo(x+dx*70,y+dy*25);g.lineTo(x+dx*70,y+dy*45);g.lineTo(x+dx*47,y+dy*45);
    }
    g.lineWidth=7;g.strokeStyle='#24244466';g.stroke();
    g.lineWidth=4;g.strokeStyle=white;g.stroke();
    rect(g,643,19,300,105,'#242444ed',22);
    if(t<7.09){
      text(g,'焦点  '+Math.round(v)+'%',793,54,26,white);
      track(g,673,93,240,v/100,aqua);
    }else{
      text(g,'絞りの辺数',734,72,23,white);
      rect(g,819,45,89,54,aqua,12);
      text(g,t<7.65?'6':'3',863,72,28);
    }
    gesture(t,actions);
  };
  paint.art=()=>{
    const c=page(960,600,paper);c.getContext('2d').drawImage(sea,0,0);return c;
  };
  return paint;
}

export async function prepare(id,compact){
  switch(id){
    case 2:return pick(compact);
    case 3:return stroke();
    case 6:return petals();
    case 59:return compare();
    case 110:return order();
    case 123:return focus();
    default:throw new Error('Unknown pilot '+id);
  }
}
