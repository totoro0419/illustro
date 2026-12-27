// The only bitmaps here are samples produced off device by full/bakeFx.py.
// Metadata tuple: tile width, height, columns, tile indices, background, labels.
const layout={
// BEGIN GENERATED PLATES
  103: [560,600,1,[0],"",[]],
  104: [500,500,2,[0,1,2,3],"#ffffff",["夕焼け","夕暮れ","青灰"]],
  105: [286,352,2,[0,1,0,2,0,3],"",[]],
  106: [286,352,2,[0,1,0,2,0,3],"",[]],
  107: [286,352,2,[0,1,0,2,0,3],"",[]],
  108: [636,226,1,[0,1,0,2],"",[]],
  109: [500,500,2,[0,1,2,1],"#363967",["縁取り","＋ 光彩","光彩 オフ"]],
  111: [500,500,2,[0,1,2,3],"#caddf7",["適用後","変更予定","変更された画素"]],
  112: [500,500,2,[0,1,1,1],"#cce8dd",["影","元の層","固定コピー"]],
  113: [500,500,2,[0,1,2,3],"#ffffff",["明るさ +32","露出 +1 EV","レベル"]],
  114: [500,500,2,[0,1,2],"#ffffff",[0,6,12]],
  115: [500,500,2,[0,1,2,3],"#ffffff",["彩度 −70","彩度 +60","自然な彩度"]],
  116: [500,500,2,[0,1,2],"#ffffff",[-10,0,10]],
  117: [500,500,2,[0,1,2,3],"#ffffff",["赤  →  黄","赤  →  桃","赤  →  濃い赤"]],
  118: [500,500,2,[0,1,2,3],"#ffffff",["白黒","赤の明るさ","色を付ける"]],
  119: [500,500,2,[0,1,2,3],"#ffffff",["4 段階","二値化","色を反転"]],
  120: [500,500,2,[0,1,2,3],"#ffffff",["honey.cube","ice.cube","plum.cube"]],
  121: [500,500,2,[0,1,2,3],"#ffffff",["半径 6 px","半径 38 px","ボックス・横"]],
  122: [500,500,2,[0,1,2,3],"#ffffff",["移動 0°","回転","ズーム"]],
  124: [500,500,2,[0,1,2,3],"#ffffff",["シャープ","アンシャープ","細部を抽出"]],
  125: [500,500,2,[0,1,2,3],"#ffffff",["ノイズ","メディアン","孤立した点だけ"]],
  126: [500,500,2,[0,1,2,3],"#ffffff",["モザイク","オフセット","画像でずらす"]],
  127: [500,500,2,[0,1,2,3],"#ffffff",["間隔 9 px","間隔 19 px","角度 45°"]],
  128: [500,500,2,[0,1,2,3],"#ffffff",["線画抽出","＋ 色の変更","線の色"]],
  129: [500,500,2,[0,1,2,3],"#36366c",["縁取り","影","光彩"]],
  130: [500,500,2,[0,1,2,3],"#ffffff",["0　単色","1　グラデ","2　縞"]],
  131: [500,500,2,[0,1,2,3],"#ffffff",["光 45°","光 −135°","元の色を残す"]],
  132: [500,500,2,[0,1,2,1],"#266688",["透明度を保つ","オフ","オン"]],
  133: [500,500,2,[0,1],"",[]],
  190: [500,500,2,[0,1,2,3],"#ffffff",["月夜","青橙","朝焼け"]],
  191: [500,500,2,[0,1,2,3],"#ffffff",["変更予定","変更された画素","適用後"]],
// END GENERATED PLATES
}
const plates=import.meta.glob('./plates/fx/*.webp',{eager:true,query:'?url&no-inline',import:'default'})
const night='#242443',blue='#395bc1',fire='#f3514a',lemon='#ffb822',aqua='#12a6a0',paper='#fff9ee',mint='#89dec9',fog='#f7f7f5';
const tau=Math.PI*2,clamp=x=>Math.max(0,Math.min(1,x)),ease=x=>clamp(x)**2*(3-2*clamp(x))
function tools(g){
 const rect=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)}
 const oval=(x,y,r,c,ry=r,a=0)=>{g.fillStyle=c;g.beginPath();g.ellipse(x,y,r,ry,a,0,tau);g.fill()}
 const line=(path,c=night,width=6)=>{g.lineJoin=g.lineCap='round';g.strokeStyle=c;g.lineWidth=width;g.stroke(new Path2D(path))}
 const path=(p,c)=>{g.fillStyle=c;g.fill(new Path2D(p))}
 const label=(s,x,y,size=31,c=night)=>{g.textAlign='center';g.textBaseline='middle';g.font='600 '+size+'px "Noto Sans CJK JP",sans-serif';g.fillStyle=c;g.fillText(s,x,y)}
 const ramp=(x,y,u,v,...colors)=>{const a=g.createLinearGradient(x,y,u,v);colors.forEach((c,i)=>a.addColorStop(i/(colors.length-1),c));return a}
 const spark=(x,y,r,c=lemon)=>{g.save();g.translate(x,y);g.scale(r,r);path('M0 -1Q.08 -.08 1 0Q.08 .08 0 1Q-.08 .08 -1 0Q-.08 -.08 0 -1Z',c);g.restore()}
 return {rect,oval,line,path,label,ramp,spark}
}
function showFX(g,id,t,gestures,material){
 const {src,stack,backing}=material,{rect,line,oval,label,ramp}=tools(g)
 const actions=[]
 const tile=(c,x,y,w)=>{rect(x,y,w,w,backing);c.draw(g,x,y,w,w)}
 // The overlay and pointer can move at any refresh rate. Blend the nearby
 // baked sample plates by opacity, independent of the current frame count.
 function sweep(progress,x,y,size){
  const value=2*clamp(progress), i=Math.min(1,Math.floor(value))
  // These samples are opaque. An extra background layer would flash
  // through the picture while the pointer is between two settings.
  stack[i][1].draw(g,x,y,size,size)
  g.globalAlpha=value-i
  stack[i+1][1].draw(g,x,y,size,size)
  g.globalAlpha=1
 }
 const u=(a,b)=>ease((t-a)/(b-a)),start=.75,at=i=>start+1.78*i,idx=[0,1,2].filter(i=>t>=at(i)).length-1

 g.save()
 if(id===114){
  const p=u(.7,2.6)-u(3.2,4.8)*.75,j=Math.round(12*p)
  sweep(p,27,40,515)
  label('RGB',746,103)
  rect(604,155,282,282,'white')
  for(let i=0;i<5;i++){
   rect(604+70*i,155,2,282,'#dedee4');rect(604,155+70*i,282,2,'#dedee4')
  }
  const y=295-j*5.5
  line('M604 435L674 365L744 '+y+'L814 225L884 155',blue,5)
  ;[[674,365],[744,y],[814,225]].forEach(([x,h],i)=>{oval(x,h,i===1?14:10,blue);oval(x,h,i===1?8:5,'white')})
  label('128   →   '+(128+j*5),744,488,28)
  actions.push([.7,2.6,q=>[744,295-66*q]],[3.2,4.8,q=>[744,229+49*q]])
 }else if(id===116){
  const p=.5+.5*u(.74,2.1)-u(2.72,4.65)
  sweep(p,24,44,512)
  oval(744,178,58,ramp(684,150,800,150,'#2c9fdd','#ffac3c'))
  rect(591,306,308,14,ramp(591,306,899,306,'#2c9fdd','#ffac3c'));oval(591+p*308,313,22,night);oval(591+p*308,313,14,paper)
  label('冷たい',638,378,28);label('暖かい',854,378,28)
  actions.push([.74,2.1,q=>[745+154*q,313]],[2.72,4.65,q=>[899-308*q,313]])
 }else if(id===112){
  tile(idx<0?src:stack[0][1],18,52,493)
  const left=544
  tile(src,left,108,106);label('影',783,161,34)
  rect(655,201,264,6,'#d5d5dd')
  const pb=idx<0?0:1
  rect(685,144,34,34,pb?blue:'#e1e2e9')
  if(pb)line('M692 162l8 8 13 -18','white',5)
  label('元を残して固定コピー',735,290,29,idx===1?blue:night)
  if(idx>=1){
    tile(stack[1][1],left,381,112)
    label('固定コピー',793,439,31)
    if(idx===2)line('M545 512H916',blue,5)
  }
  actions.push([at(0),at(0)+.15,[704,162]],[at(1),at(1)+.18,[707,287]])
 }else if([113,119,121,122,125,126,129].includes(id)){
  // Simultaneous comparisons retain the original input for all three calculations.
  for(let i=0;i<3;i++){
   const x=21+311*i,a=at(i),q=u(a,a+.28)
   tile(src,x,89,298)
   g.globalAlpha=q;tile(stack[i][1],x,89,298);g.globalAlpha=1
   label(stack[i][0],x+149,457,30,t>=a?night:'#777b89')
   if(t>=a)rect(x+36,495,226,5,i===idx?blue:'#d8d8e0')
   actions.push([a,a+.15,[x+148,462]])
  }
 }else{
  const k=idx<0?0:idx
  tile(k?stack[k-1][1]:src,26,37,526)
  if(idx>=0){g.globalAlpha=u(at(k),at(k)+.24);tile(stack[k][1],26,37,526);g.globalAlpha=1}
  for(let i=0;i<3;i++){
   const y=148+i*151,active=i===idx
   if(id===109){
    const on=i===0?idx>=0:i===1?idx===1:false
    if(i<2){rect(604,y-19,39,39,on?blue:'#dadde9');if(on)line('M612 '+y+'l9 9 14 -18','white',6)}
    if(i<2)label(stack[i][0],772,y,33)
    actions.push([at(i),at(i)+.15,[624,i?299:y]])
   }else{
    tile(stack[i][1],590,y-46,92)
    label(stack[i][0],812,y,stack[i][0].length>7?26:29,active?blue:night)
    if(active)rect(590,y+56,332,5,blue)
    actions.push([at(i),at(i)+.15,[758,y+8]])
   }
  }
  if(id===191){
   // A registered detail loupe on one isolated mark.
   const sx=130,sy=90,lx=157,ly=171
   g.save();g.beginPath();g.arc(lx,ly,83,0,tau);g.clip()
   ;(idx<0?src:stack[idx][1]).crop(g,sx-10,sy-10,20,20,lx-83,ly-83,166,166)
   g.restore();g.beginPath();g.arc(lx,ly,83,0,tau);g.lineWidth=5;g.strokeStyle=night;g.stroke()
   line('M215 231L262 278',night,12)
  }
  if(id===191&&idx===0){
   for(let i=2;i<8;i++){const x=26+(13+i*117%469)*1.052,y=37+(19+i*71%450)*1.052;g.beginPath();g.strokeStyle='#e71d6b';g.lineWidth=3;g.arc(x,y,14+2*Math.sin(7*t),0,tau);g.stroke()}
  }
 }
 gestures(t,actions,.46);g.restore()
}
// The editor paper gets the source artwork alone. These vector studies
// share their geometry with the demonstration, independently of its controls.
const artBoards={
  97:[30,44,500,500],98:[43,33,456,530],100:[57,63,392,312],
  101:[36,42,497,504],102:[44,57,465,484],103:[35,53,490,494],189:[31,47,518,508]
}
function subtraction(g,cx,cy,t,editable){
 const {rect,oval,spark}=tools(g)
 g.save();g.beginPath();g.rect(30,44,500,500);g.clip()
 rect(30,44,500,500,night);oval(260,280,163,lemon)
 g.globalAlpha=.58+.42*ease((t-.8)/.4)
 oval(cx,cy,144,t<.8?mint:night);g.globalAlpha=1
 if(editable){
   g.setLineDash([7,8]);g.strokeStyle='white';g.lineWidth=3;g.beginPath();g.arc(cx,cy,144,0,tau);g.stroke();g.setLineDash([])
   oval(cx,cy,11,paper)
 }
 for(const [x,y,r] of [[95,115,36],[450,425,42],[131,474,20],[405,310,22]])spark(x,y,r,paper)
 g.restore()
}
function winter(g,t){
 const {rect,path,oval,label}=tools(g)
 rect(43,33,456,530,'#fcf0cf');oval(161,117,53,fire)
 path('M43 457L157 414L225 447L415 384L499 441V563H43','#6fb3bc')
 path('M43 439L177 461L310 445L499 501V563H43','#30718a')
 for(let i=0;i<18;i++)oval(60+23*i,496+Math.cos(13*i)*22,17,'#afd9d6',2.6)
 if(t<.76)label('冬の海 12月',271,264,55)
 else{
   const dy=65+13*ease((t-3.6)/1.14)
   for(const [i,s] of [...'冬の海'].entries())label(s,371,116+i*dy,57)
   if(t>=2.1)label('12',288,124,44);else{label('1',288,124,42);label('2',288,189,42)}
   label('月',288,124+(t>=2.1?dy:2*dy),53)
 }
}
function season(g,x,right,title){
 const {rect,spark,label}=tools(g)
 rect(x-196,63,392,312,right?'#e3f0ee':'#ffe9d2')
 for(let j=0;j<6;j++)spark(x-156+j*62,108+Math.sin(2*j)*17,12,right?blue:fire)
 label(title,x,221,99,right?'#237c7b':night)
}
function sphere(g,i,x,y,r){
 const {rect,oval}=tools(g)
 const grad=i===3?g.createConicGradient(0,x,y):i===1?g.createRadialGradient(x,y,0,x,y,r):g.createLinearGradient(x-r,y,x+r,y)
 grad.addColorStop(0,i===2?lemon:blue)
 if(i===2)grad.addColorStop(.5,blue)
 grad.addColorStop(1,lemon)
 rect(36,42,497,504,paper);oval(x,y,r,grad)
}
function dusk(g,sky){
 const {rect,oval,path}=tools(g)
 rect(44,57,465,484,sky);oval(304,358,90,'#fff7cf')
 path('M44 414L103 443L181 396L327 457L455 409L509 427V541H44','#625886')
 path('M44 459L199 493L296 475L415 447L509 462V541H44',night)
}
function heartShape(g){
 const {rect,ramp,path}=tools(g)
 rect(35,53,490,494,'#eae5db')
 path('M274 487C240 455 69 341 73 202C80 79 218 83 271 167C363 37 504 116 480 252C461 347 378 419 274 487Z',ramp(73,0,480,0,'#d13467','#ff9365','#fffb89'))
}
function rosette(g,t){
 const {rect,oval}=tools(g)
 const picked=t>=.88,repeat=t>=4.13
 rect(31,47,518,508,'#ffe8ce')
 for(let j=0;j<8;j++){
   const a=tau*j/8,x=290+136*Math.cos(a),y=301+136*Math.sin(a)
   const hot=(repeat&&(j===0||j===1||j===7||j===4))||(picked&&!repeat&&j===0)
   oval(x,y,83,[fire,'#f16a4d',aqua,blue,fire,blue,aqua,'#f46143'][j],45,a)
   if(hot){g.beginPath();g.ellipse(x,y,83,45,a,0,tau);g.setLineDash([9,7]);g.lineDashOffset=-t*30;g.strokeStyle=night;g.lineWidth=4;g.stroke();g.setLineDash([])}
 }
 oval(290,301,47,lemon)
}

export function artwork(id,paint){
 const canvas=document.createElement('canvas')
 if(artBoards[id]){
   const [x,y,w,h]=artBoards[id]
   canvas.width=2*w;canvas.height=2*h
   const g=canvas.getContext('2d')
   g.scale(2,2);g.translate(-x,-y)
   switch(id){
    case 97:subtraction(g,345,215,0,false);break
    case 98:winter(g,0);break
    case 100:season(g,253,false,'春色');break
    case 101:sphere(g,0,283,295,194);break
    case 102:dusk(g,tools(g).ramp(0,57,0,511,'#454992','#fff2ad'));break
    case 103:heartShape(g);break
    case 189:rosette(g,0);break
   }
 }else{
   // Use the exact source tile, including the chosen backdrop for alpha.
   // Watercolour starts on empty paper, so show its first sample stroke.
   const tile=paint.base
   canvas.width=tile.width;canvas.height=tile.height;
   const g=canvas.getContext('2d')
   g.fillStyle=layout[id][4]||'white'
   g.fillRect(0,0,tile.width,tile.height)
   tile.draw(g,0,0,tile.width,tile.height)
 }
 return canvas
}

function geometric(g,id,t,gestures,heart){
 const {rect,oval,line,label}=tools(g),p=(a,b)=>ease((t-a)/(b-a)),actions=[]
 const tap=(a,x,y)=>actions.push([a,a+.15,[x,y]])
 const button=(s,x,y,on=false,w=248)=>{
  rect(x-w/2,y-35,w,70,on?'#e6eafa':'white');label(s,x,y,s.length>8?26:31,on?blue:night)
  if(on)rect(x-w/2,y+34,w,5,blue)
 }
 const check=(x,y,on)=>{rect(x,y,40,40,on?blue:'#dcdfe8');if(on)line('M'+(x+7)+' '+(y+20)+'l8 9 17 -20','white',6)}
 if(id===97){
  const k=p(3.65,4.94),cx=345+64*k,cy=215-25*k
  subtraction(g,cx,cy,t,t<1.9||t>=3.18&&t<5.16)
  button('重なる部分を引く',738,143,t>=.8,326);button('2つの形を組み合わせる',738,294,t>=1.9,330)
  button('演算前の形を直す',738,446,t>=3.18,326)
  tap(.8,683,141);tap(1.9,674,297);tap(3.18,765,451)
  actions.push([3.65,4.94,q=>[345+64*q,215-25*q]])
 }else if(id===98){
  winter(g,t)
  button('縦書き',711,137,t>=.76)
  check(553,256,t>=2.1);label('2桁数字を横に並べる',752,277,28)
  label('文字間隔',710,403,28);rect(571,459,283,7,'#cecfda');oval(626+159*p(3.6,4.74),462,17,blue)
  tap(.76,698,140);tap(2.1,572,273);actions.push([3.6,4.74,q=>[626+159*q,462]])
 }else if(id===100){
  const baked=t>=3.25
  for(let i=0;i<2;i++){
   const x=253+i*454
   season(g,x,i,i||t<1.55?'春色':'夏色')
   if(!i&&t>.53&&t<2.4){rect(x-100,158,99,126,'#5159dd30');rect(x-102,155,4,128,blue)}
   label(i&&baked?'画素':'文字',x,333,28)
   if(i&&baked){
    for(let j=0;j<8;j++)for(let k=0;k<5;k++)rect(x+102+10*j,244+10*k,9,9,k+j<6?'#237c7b':'white')
   }
  }
  button('文字を編集',253,466,t>.53);button('描画用レイヤーへ変換',707,466,baked,377)
  tap(.53,253,466);actions.push([1.15,1.48,q=>[150+100*q,213]])
  tap(3.25,667,466);tap(4.65,736,214)
 }else if(id===101){
  const labels=['直線','放射','反射','角度'],i=[1.6,2.86,4.12].filter(a=>t>=a).length
  const x=283,y=295,r=194
  sphere(g,i,x,y,r)
  const u=p(.35,1.26)
  if(t<1.53){
   line('M'+(x-r)+' '+y+'h'+(2*r*u),paper,4)
   oval(x-r,y,12,paper);oval(x-r+2*r*u,y,12,paper)
  }
  actions.push([.35,1.26,q=>[x-r+2*r*q,y]])
  labels.forEach((s,j)=>{button(s,729,122+117*j,j===i);if(j)tap(.34+1.26*j,721,122+117*j)})
 }else if(id===102){
  const m=.5+.22*p(2.3,3.9),mid=t<1.55?'#fff':'#fa7c66',sky=(x,y,x1,y1)=>{
   const d=g.createLinearGradient(x,y,x1,y1);d.addColorStop(0,'#454992');if(t>=.73)d.addColorStop(m,mid);d.addColorStop(1,'#fff2ad');return d
  }
  dusk(g,sky(0,57,0,511))
  button('色を追加',724,106,t>=.73)
  rect(562,240,342,51,sky(562,0,904,0))
  for(const [u,c] of [[0,'#454992'],[1,'#fff2ad'],...(t>=.73?[[m,mid]]:[])]){oval(562+342*u,291,24,night);oval(562+342*u,291,19,c)}
  ;['#ffbe58','#fa7c66','#a4ddcd','#9c6abb'].forEach((c,j)=>oval(602+89*j,448,34,c))
  tap(.73,707,110);tap(1.55,691,448);actions.push([2.3,3.9,q=>[733+75.24*q,291]])
 }else if(id===103){
  const k=[1.17,2.58,4.1].filter(a=>t>=a).length
  heartShape(g)
  if(k>0){
    g.save()
    if(k===1){g.beginPath();g.rect(280,50,250,499);g.clip()}
    heart.draw(g,0,0,560,600)
    g.restore()
  }
  if(k===1)line('M280 63V538','white',4)
  button('通常',732,122,k===0);button('左右で比較',732,229,k===1);button('形状に沿う候補',732,336,k===2,300)
  check(570,442,k===3);label('候補を採用する',754,463,34)
  tap(1.17,684,229);tap(2.58,684,336);tap(4.1,589,462)
 }else if(id===189){
  const u=p(2.09,3.48)
  rosette(g,t)
  check(585,95,t<1.7);label('つながった部分だけ',785,116,28)
  label('色の許容範囲',742,232);rect(601,290,280,6,'#d5d5dd');oval(632+53*u,293,16,blue)
  button('色をタップして選ぶ',742,426,t>.48,356)
  tap(.41,740,435);tap(.88,424,296);tap(1.7,609,115);actions.push([2.09,3.48,q=>[632+53*q,293]]);tap(3.76,714,425);tap(4.13,422,299)
 }
 gestures(t,actions,.43)
}
// Reveal a precomputed swatch along the same curve as the pointer. A
// straight wipe cut off the top of the curve and exposed colours ahead
// of the brush. This mask is independent of the wet paint engine.
function strokeMask(id,curve){
 const radius=id===105?63:id===133?44:48
 const points=Array.from({length:61},(_,i)=>curve(i/60))
 return (g,q)=>{
  const disk=([x,y])=>{g.moveTo(x+radius,y);g.arc(x,y,radius,0,tau)}
  g.beginPath()
  for(let i=0;i<60*q;i++)disk(points[i])
  disk(curve(q));g.clip()
 }
}
function showWet(g,id,t,gestures,m,mask){
 const {rect,oval,line,label}=tools(g),actions=[]
 const paint=(i,x,y,a,d,scale=1)=>{
  const [src,result,curve]=m[i],q=ease((t-a)/d)
  const path=u=>{const [px,py]=curve(u);return [x+px*scale,y+py*scale]}
  const {width:w,height:h}=src
  g.save();g.translate(x,y);g.scale(scale,scale)
  rect(0,0,w,h,'white')
  if(q<1)src.draw(g,0,0,w,h)
  if(q>0){
   if(q<1){mask(g,q);rect(0,0,w,h,'white')}
   result.draw(g,0,0,w,h)
  }
  g.restore()
  actions.push([a,a+d,path])
 }
 if(id===133){
  rect(39,48,500,500,paper)
  paint(0,39,48,2.54,1.86)
  label('クローン',754,115,35,t>.32?blue:night);label('元を指定',754,217,35,t>.92&&t<2?blue:night)
  if(t>.92&&t<2.17)rect(642,267,220,5,blue)
  const mark=(x,y)=>{oval(x,y,18,night);oval(x,y,12,paper);oval(x,y,8,blue)}
  if(t>1.65&&t<4.73)mark(267,221+97*ease((t-2.54)/1.86))
  if(t>2.54&&t<4.4){
   const y=221+97*ease((t-2.54)/1.86)
   g.setLineDash([5,8]);line('M287 '+y+'H344','white',4);g.setLineDash([])
  }
  rect(627,320,242,112,'white')
  m[0][0].crop(g,283,140,80,150,639,329,63,94);m[0][1].crop(g,283,140,80,150,791,329,63,94)
  line('M723 379H770M753 362L770 379L753 396',night,5)
  actions.unshift([.32,.47,[732,114]],[.92,1.08,[715,216]],[1.65,1.8,[267,221]])
 }else if(id===108){
  const q=ease((t-2.13)/1.35),p=t>4.6?0:q
  label('混色の試し描き',480,72,30)
  paint(0,162,138,.5,1.32)
  if(p){g.globalAlpha=p;rect(162,138,636,226,'white');m[1][1].draw(g,162,138,636,226);g.globalAlpha=1}
  label('顔料量',219,460,30);rect(312,457,311,7,'#d1d6de');oval(350+237*q,460,17,blue)
  label(t>4.6?'現在へ':'開始時',755,460,30,t>4.6?blue:night)
  actions.push([2.13,3.48,u=>[350+237*u,460]],[4.6,4.76,[747,459]])
 }else{
  const words={105:['ぼかし','指先','混色'],106:['顔料 多め','水量 多め','ふち 強め'],107:['粒状感 5%','粒状感 97%','紙目 12 px']}[id]
  for(let j=0;j<3;j++){
   const x=31+j*306,a=.62+j*1.64
   label(words[j],x+143,97,30,t>=a?night:'#787b86')
   if(t>=a&&t<a+1.4)rect(x+48,129,190,5,blue)
   paint(j,x,165,a,1.23)
  }
 }
 gestures(t,actions,.47)
}

// Only the currently selected tip owns a decoded image. Dropping its draw
// callback releases that reference, including when changing orientation.
async function loadTiles(id) {
  const [width,height,columns,order] = layout[id]
  const image = new Image()
  image.decoding = 'async'
  image.src = plates[`./plates/fx/${id}.webp`]
  await image.decode()
  return order.map(index => {
    const x = (index % columns)*(width+4)+2
    const y = Math.floor(index/columns)*(height+4)+2
    return {
      width, height,
      draw(g,dx,dy,dw,dh) {
        g.drawImage(image,x,y,width,height,dx,dy,dw,dh)
      },
      crop(g,sx,sy,sw,sh,dx,dy,dw,dh) {
        g.drawImage(image,x+sx,y+sy,sw,sh,dx,dy,dw,dh)
      },
    }
  })
}

function strokePath(id,{width,height}) {
  if (id===105) return u => [69+149*u,237-147*u]
  if (id===108) return u => [width*(.08+.84*u),height*(.5-.18*Math.sin(tau*u))]
  if (id===133) return u => [322,173+97*u]
  return u => [width*(.16+.68*u),height*(.5-.27*Math.sin(4*u+.71))]
}

export async function prepare(id) {
  const tiles = layout[id] ? await loadTiles(id) : []
  let draw
  if ([97,98,100,101,102,103,189].includes(id)) {
    draw = (g,t,gesture) => geometric(g,id,t,gesture,tiles[0])
  } else if ((id>=105 && id<=108) || id===133) {
    const curve = strokePath(id,tiles[0])
    const samples = Array.from({length: tiles.length/2},(_,i) => [tiles[2*i],tiles[2*i+1],curve])
    const mask=strokeMask(id,curve)
    draw = (g,t,gesture) => showWet(g,id,t,gesture,samples,mask)
  } else {
    if (!tiles.length) throw new Error(`Missing effect plate for tip ${id}`)
    const [,,,,backing,labels] = layout[id]
    const offset = tiles.length-labels.length
    const stack = labels.map((label,i) => [label,tiles[i+offset]])
    const material = {src:tiles[0],stack,backing}
    draw = (g,t,gesture) => showFX(g,id,t,gesture,material)
  }
  const paint = (g,t,gesture) => {
    g.save()
    g.fillStyle = fog
    g.fillRect(0,0,960,600)
    draw(g,t,gesture)
    g.restore()
  }
  // The colour-temperature strip is ordered cool, neutral, warm.
  paint.base=tiles[id===116||id===106||id===107?1:0]
  return paint
}
