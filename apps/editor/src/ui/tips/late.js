// The second half of each clip is a schematic. No editor data is modified.
// The paper is a separate drawing pass. Share the actual vector shapes
// with the demo, never its keycaps, examples, labels, frames or arrows.
export function artwork(id){
 const canvas=document.createElement('canvas')
 const [w,h]=({
   134:[482,454],135:[404,310],142:[284,264],144:[440,316],
   145:[580,384],146:[10,9],149:[316,316],150:[224,224],151:[555,344],
   154:[420,420],155:[620,364],156:[400,310],158:[350,350],159:[340,324],
   175:[356,334],178:[399,420],182:[442,360],
 })[id]||[336,264]
 const scale=Math.floor(900/Math.max(w,h))
 canvas.width=w*scale;canvas.height=h*scale
 const g=canvas.getContext('2d')
 g.scale(scale,scale)
 g.fillStyle='#fff';g.fillRect(0,0,w,h)
 draw(id,g,0,null,true)
 return canvas
}

export function prepare(id){return (g,t,gesture)=>draw(id,g,t,gesture,false)}

function draw(id,g,t,gesture,art){
 const I='#252543',A='#5157d9',P='#dedff7',W='#fff',F='#f7f7f5',O='#f67c54',T='#218b98',Y='#ffbe43',S='#94dae2',D='#acb3c5'
 const u=(a,b=1)=>Math.max(0,Math.min(1,(t-a)/b)),e=(a,b=1)=>{const x=u(a,b);return x*x*(3-2*x)}
 const acts=[],tap=(x,y,a)=>acts.push([a,a+.16,[x,y]]),drag=(a,b,f)=>acts.push([a,b,f])
 const obj=(x,y,s,fn,rot=0,flip=1)=>{g.save();g.translate(x,y);g.rotate(rot);g.scale(s*flip,s);fn();g.restore()}
 const rect=(x,y,w,h,c,r=0,b=0)=>{g.beginPath();g.roundRect(x,y,w,h,r);if(b){g.strokeStyle=c;g.lineWidth=b;g.stroke()}else{g.fillStyle=c;g.fill()}}
 const dot=(x,y,r,c)=>{g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()}
 const txt=(s,x,y,n=32,c=I)=>{g.fillStyle=c;g.textAlign='center';g.textBaseline='middle';g.font='bold '+n+'px "Noto Sans CJK JP"';g.fillText(s,x,y)}
 const path=(p,c,w=0)=>{g.beginPath();p.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));if(w){g.strokeStyle=c;g.lineWidth=w;g.lineCap='round';g.lineJoin='round';g.stroke()}else{g.fillStyle=c;g.fill()}}
 const hline=(x,y,a,b,c=I,w=5)=>path([[x,y],[a,b]],c,w)
 const frame=(x,y,w,h,c=A)=>{g.setLineDash([9,8]);rect(x,y,w,h,c,3,3);g.setLineDash([])}
 const key=(s,x,y,on=false,w=175)=>{rect(x-w/2,y-31,w,62,on?A:W,12);rect(x-w/2,y-31,w,62,on?A:D,12,2);txt(s,x,y-1,25,on?W:I)}
 const arrow=(x,y)=>{hline(x-29,y,x+28,y,A,6);path([[x+12,y-14],[x+28,y],[x+12,y+14]],A,6)}
 const check=(x,y)=>path([[x-16,y],[x-5,y+11],[x+18,y-13]],T,8)
 const grid=(x,y,w,h,z=20)=>{g.save();rect(x,y,w,h,W);g.clip();for(let i=0;i<w/z;i++)for(let j=i%2;j<h/z;j+=2)rect(x+i*z,y+j*z,z,z,'#d8dbe1');g.restore()}
 function boat(x,y,s,colour=O,step=3){
  obj(x,y,s,()=>{path([[-96,18],[98,18],[61,60],[-60,60]],I)
   if(step>0){hline(-5,15,-5,-107,I,6);path([[-17,-96],[-17,6],[-83,6]],colour)}
   if(step>1)path([[6,-80],[78,6],[6,6]],W)
   if(step>2)path([[-5,-109],[41,-98],[-5,-85]],Y)
  })
 }
 function sea(x,y,s,color=O,step=4,mirror=1){
  obj(x,y,s,()=>{rect(-168,-132,336,264,S);dot(89,-65,39,'#fff1af')
   path([[-168,6],[-96,-31],[0,16],[123,-12],[168,8],[168,42],[-168,42]],T)
   rect(-168,19,336,113,'#317293')
   for(let j=0;j<4;j++){hline(-140+17*(j%2),58+j*17,-118+17*(j%2),58+j*17,S,4);hline(67+15*(j%2),41+j*19,112+15*(j%2),41+j*19,S,4)}
   if(step)boat(-24,26,.88,color,step-1)
  },0,mirror)
 }
 function bird(x,y,s,c=Y,f=1,eye=true,grey=false){
  const [tail,wing,outline]=grey?['#727272','#939393','#272727']:[T,O,I];
  obj(x,y,s,()=>{path([[-95,2],[-145,-31],[-122,30],[-72,57]],tail);rect(-103,-50,183,137,c,70);dot(44,-40,64,c);path([[102,-54],[142,-36],[103,-22]],wing);rect(-83,-12,100,65,wing,33);if(eye)dot(66,-53,10,outline);for(let q of [-34,26]){hline(q,86,q,112,outline,7);hline(q,112,q+17,112,outline,7)}},0,f)
 }
 const curve=(f,z,c=I,w=9)=>{if(z>0)path(Array.from({length:65},(_,i)=>f(z*i/64)),c,w)}
 function petals(x,y,s,n=6,c=O){
  obj(x,y,s,()=>{for(let j=0;j<n;j++)obj(0,0,1,()=>rect(-30,-105,60,94,c,30),j*Math.PI/3);dot(0,0,33,Y)})
 }
 function page(x,y,s,colour,ext){
  obj(x,y,s,()=>{path([[-124,-155],[62,-155],[124,-93],[124,155],[-124,155]],W);path([[62,-155],[62,-93],[124,-93]],P)
   sea(0,-13,.62,colour);txt(ext,0,110,26)})
 }
 function waves(){
  dot(455,76,31,Y)
  for(const [y,color] of [[235,'#9cdfe3'],[273,'#477ba4']]){
   g.beginPath();g.moveTo(0,y)
   g.bezierCurveTo(178,y-110,291,y+82,555,y-19)
   g.lineTo(555,344);g.lineTo(0,344);g.fillStyle=color;g.fill()
  }
 }
 function stickers(){
   rect(0,0,399,420,W)
   petals(108,115,.8);bird(291,97,.59)
   dot(110,296,81,S);boat(110,302,.79);petals(291,312,.8,6,T)
 }
 const heart=['001101100','011111110','110111011','111111111','011111110','001111100','000111000','000010000']
 if(art){
  switch(id){
   case 134:rect(0,0,482,454,'#dff0f3');boat(234,255,1.84,O,0);break
   case 135:bird(202,148,1.15);break
   case 137:sea(168,132,1);dot(144,183,5,W);break
   case 142:rect(0,0,284,264,S);boat(142,149,1);break
   case 144:dot(106,93,48,Y);break
   case 145:bird(290,186,1.48);break
   case 146:heart.forEach((row,y)=>[...row].forEach((v,x)=>{if(v==='1')rect(x+.5,y+.5,1,1,O)}));break
   case 149:petals(158,158,.96);break
   case 150:rect(0,0,224,224,'#e7f4ed');petals(112,112,.74,6,T);break
   case 151:waves();break
   case 154:petals(210,210,1.55);break
   case 155:bird(320,171,1.32);hline(456,54,587,154,I,10);break
   case 156:bird(200,154,1.07,S);break
   case 158:dot(175,175,141,I);dot(175,175,132,W);break
   case 159:
    path([[43,72],[115,107],[225,107],[297,72],[278,196],[220,244],[120,244],[62,196],[43,72]],I,7)
    dot(121,162,10,I);dot(219,162,10,I);path([[158,188],[182,188],[170,201]],I)
    hline(170,201,154,213,I,5);hline(170,201,186,213,I,5);break
   case 175:grid(0,0,356,334);bird(178,152,1.13);break
   case 178:stickers();break
   case 182:bird(221,180,1.43,S);break
   case 169:sea(168,132,1,O,0);break
   case 184:sea(168,132,1,T);break
   case 185:sea(168,132,1,O,1);break
   case 147:case 148:case 157:case 161:case 165:case 166:
   case 170:case 171:case 176:case 181:sea(168,132,1);break
   default:throw Error('Missing paper '+id)
  }
  return
 }
 switch(id){
 case 134:{
  sea(207,180,.85)
  for(let i=0;i<4;i++)dot(115+i*63,387,27,[T,I,O,Y][i])
  rect(402,65,482,454,"#dff0f3");boat(636,320,1.84,O,t<3.45?0:t<4.1?1:t<4.65?2:3)
  const f=v=>[627,123+224*v];curve(f,u(1.45,.9),I,11)
  drag(1.45,2.35,f);tap(240,387,2.72);tap(569,273,3.31)
  break}
 case 135:{
  const mirror=t>1.28?-1:1,grey=t>3.36
  txt('資料',248,79);txt('作品',712,79)
  rect(46,139,404,310,W);rect(510,139,404,310,W)
  bird(247,287,1.15,grey?'#c5c5c5':Y,mirror,true,grey);bird(712,287,1.15)
  key('左右反転',149,513,mirror<0);key('グレー',348,513,grey);tap(149,513,1.15);tap(348,513,3.23);break}
 case 137:{
  const z=2.9-1.78*e(2.65,.55)
  g.save();rect(84,46,792,407,W);g.clip();sea(480+22*z,260+10*z,z)
  dot(480-2*z,260+61*z,5*z,W);g.restore()
  key('全体を表示',480,519,t>2.65,205);tap(480,517,2.52);break}
 case 142:{
  rect(62,108,355,332,W)
  obj(236,258,1,()=>{rect(-142,-132,284,264,S);boat(0,17,1)})
  frame(94,126,284,264);txt('見えている絵',233,490,30)
  arrow(477,270);rect(540,108,355,332,W);frame(573,126,284,264)
  if(t>2.44){rect(573,126,284,264,S);boat(715,275,1)}
  key('元の位置に貼り付け',717,493,t>2.44,280);tap(716,493,2.3);if(t>3.1)check(848,149);break}
 case 144:{
  const a=(e(.55,.95)-e(4.2,.83))*.62
  obj(480,250,1,()=>{rect(-220,-158,440,316,W);dot(-114,-65,48,Y)
   const f=v=>[-166+332*v,97-154*Math.sin(Math.PI*v)]
   curve(f,u(1.75,1.86),T,15)},a)
  const b=.62
  drag(1.75,3.61,v=>{let x=-166+332*v,y=97-154*Math.sin(Math.PI*v);return [480+x*Math.cos(b)-y*Math.sin(b),250+x*Math.sin(b)+y*Math.cos(b)]})
  txt(Math.round(a*180/Math.PI)+'°',315,534);key('回転を戻す',548,536,t>4.2,195);tap(547,535,4.08);break}
 case 145:{
  const f=t>1.32&&t<4.38
  rect(190,48,580,384,W);bird(480,234,1.48,Y,f?-1:1)
  key('左右反転',480,513,f);tap(480,513,1.18);tap(480,513,4.24);break}
 case 146:{
  const pat=heart
  function pixel(x,y,z,line){pat.forEach((r,j)=>[...r].forEach((v,i)=>{rect(x+i*z,y+j*z,z,z,(v==='1'||(j===2&&((t>1.7&&i===2)||(t>3.1&&i===6))))?O:W);if(line)rect(x+i*z,y+j*z,z,z,'#9598aa',0,1)}))}
  pixel(72,84,52,true);pixel(683,197,18,false);txt('1 px',765,411);tap(202,214,1.55);tap(410,214,2.95);break}
 case 147:{
  sea(480,257,1.48);const w=169+83*e(3.48,.55)
  if(t>1.54&&t<3.9)for(let i of [-1,1])rect(480+(i<0?-252:w),60,252-w,396,F)
  if(t<1.54)frame(311,63,338,389,I)
  key('切り抜き',315,529,t>=1.54&&t<3.48);key('外側を復元',641,529,t>=3.48,205)
  tap(315,529,1.41);tap(641,529,3.35);break}
 case 148:{
  txt('1200 px',257,76);txt('1200 px',708,76)
  sea(256,290,1.12);sea(709,290,1.12-.56*e(1.68,.73))
  txt('150 dpi',256,492);txt(t<1.68?'150 dpi':'300 dpi',709,492,32,A)
  txt('20.32 cm',256,546,28,T);txt(t<1.68?'20.32 cm':'10.16 cm',709,546,28,T);tap(710,492,1.54);break}
 case 149:{
  rect(91,96,316,316,W);txt('1200 × 1200',249,250,33);key('保存',249,487,t>1.18)
  tap(249,487,1.05);if(t>1.18){arrow(480,252);key('正方形',710,487,t>3.01);tap(710,487,2.88)}
  if(t>3.01){rect(552,96,316,316,W);petals(710,254,.96,Math.ceil(6*u(3.1,1.5)))}break}
 case 150:{
  const z=224
  g.save();rect(74,54,812,402,'#e7f4ed');g.clip()
  for(let a=-2;a<=2;a++)for(let b=-1;b<=1;b++){
   const x=480+z*a,y=255+z*b;petals(x,y,.74,6,T);petals(x+112,y-112,.62,Math.ceil(u(.66,2.05)*6),O)
   const f=v=>[x+65+96*v,y+25+18*Math.sin(6*v)];curve(f,u(2.98,1.24),I,7)
  }g.restore();frame(368,143,224,224);drag(2.98,4.22,v=>[545+96*v,280+18*Math.sin(6*v)]);txt('3 × 3',480,528);break}
 case 151:{
  const f=v=>[220+390*v,236+71*Math.sin(5*v)]
  const dx=153*e(3.15,1.4),dy=42*e(3.15,1.4)
  obj(dx,dy,1,()=>{rect(132,75,555,344,W);obj(132,75,1,waves);curve(f,u(.62,1.77),T,18)})
  drag(.62,2.39,f);drag(3.15,4.55,v=>[322+153*v,333+42*v])
  key('ペン',362,527,t<2.87);key('指',598,527,t>=2.87);break}
 case 154:{
  petals(480,253,1.55,(t>1.25&&t<3.46)?4:6)
  for(let i of [0,1]){
   const x=i?650:314,a=i?3.33:1.12
   for(let j=0;j<2+i;j++){const X=x+(j-(1+i)*.5)*59,Y=468
    dot(X,Y,24,P);dot(X,Y,21*(1-.39*(e(a,.12)-e(a+.18,.12))),t>=a&&t<a+.35?A:I)}
   txt(i?'やり直す':'元に戻す',x,541,29,(t>1.24&&t<3.45?!i:t>3.45&&i)?A:I)
  }break}
 case 155:{
  bird(480,232,1.32)
  let f=v=>[616+131*v,115+100*v]
  curve(f,1,I,10);curve(f,u(1.52,1.35),F,39);drag(1.52,2.87,f)
  const ink=v=>[100+144*v,182+55*Math.sin(Math.PI*v)]
  curve(ink,u(3.79,1.06),T,10);drag(3.79,4.85,ink)
  key(t>=1.52&&t<2.88?'消しゴム':'ペン',480,493,t>=1.52&&t<2.88)
  break}
 case 156:{
  key('左右反転',271,171,true,205);arrow(480,171);key(t>1.32?'F':'…',685,171,t>1.32,106)
  tap(685,171,1.2);bird(480,384,1.07,S,t<3.4?1:-1)
  if(t>2.4){key('F',685,401,t>3.4,94);tap(686,401,3.3)}break}
 case 157:{
  const n=Math.floor(u(.22,1.35)*5)
  txt('スポイト'.slice(0,n)+(t<1.66?'│':''),480,71,36,A)
  sea(290,292,1.18);dot(729,265,81,t<3.18?I:O)
  if(t>1.69){key('スポイト',726,455,t>2.3);tap(726,455,2.15);tap(212,287,3.05)}
  if(t>3.25){const f=v=>[600+270*v,365+21*Math.cos(Math.PI*2*v)];curve(f,u(4,1),O,15);drag(4,5,f)}break}
 case 158:{
  const labels=['戻す','進む','左右反転','上下反転',t<1.53?'ペン':'塗り']
  for(let j=0;j<5;j++)key(labels[j],144+j*168,103,j===4&&t>1.53,150)
  dot(480,340,141,I);dot(480,340,132,t<4.01?W:Y)
  if(t>4)petals(480,341,.79,6,O)
  tap(815,101,1.38);tap(815,101,2.75);tap(470,343,3.86);break}
 case 159:{

  for(let j=0;j<3;j++){
   const a=216+j*86-(j===2?172:0)*e(.83,1)+(j!==2?86:0)*e(.83,1)
   key(['ペン','塗り','選択'][j],226,a,j===2,224)
  }
  drag(.83,1.83,v=>[226,388-172*v]);arrow(480,310);key('配置を保存',709,168,t>2.64,216);tap(706,164,2.5)
  if(t>2.64){key('線画',709,295,t>4.15);tap(710,293,4);if(t>4.15)check(708,392)}
  break}
 case 161:{
  const a=e(.99,.55)-e(4.72,.53)
  sea(480,300,1.77+.43*a)
  for(let j of [-1,1])obj(480+j*(380+210*a),0,1,()=>{rect(-100,0,200,600,W)
   for(let n=0;n<6;n++){dot(0,104+n*78,23,[A,S,O,I,T,Y][n])}})
  key(a>.4?'終了':'集中表示',799,49,a>.4,167);tap(799,49,.87);tap(799,49,4.57)
  break}
 case 165:{
  txt('画面の描画を軽くする',480,70,31)
  key('OFF',229,462,t<2.12,128);key('ON',728,462,t>=2.12,128);tap(728,462,2)
  sea(229,262,1.02);arrow(480,262);if(t>=2.12)sea(728,262,1.02)
  txt('3000 × 3000 px',227,539,28);if(t>=2.12)txt('3000 × 3000 px',728,539,28);break}
 case 166:{
  sea(337,273,1.47,t>2.2&&t<4.31?A:O)
  key('名前を付ける',750,151,t>1,230);tap(748,150,.86)
  if(t>1){sea(751,297,.53);txt('赤い帆',751,408,27);tap(743,305,4.17)}
  if(t>2.16)dot(334,526,21,A);break}
 case 169:{
  sea(261,255,1.06,O,Math.min(4,Math.ceil(t*3)))
  if(t>1.5){txt('自動保護',260,466);check(261,525)}
  key('保存',701,95,t>2.74);tap(700,94,2.63)
  if(t>2.74){arrow(489,275);page(706,308,1.04,O,'.illustro');check(707,525)}break}
 case 170:case 171:{
  const copy=id===170
  page(226,277,1.15,O,'A.illustro')
  key(copy?'復元コピーを開く':'別名で保存',656,91,t>1.55,290);tap(655,89,1.41)
  if(t>1.55){arrow(460,288);page(699,309,.93,copy?T:t>3.35?A:O,copy?'復元コピー':'B.illustro')}
  if(t>3.38){txt('元の作品',229,518,28);txt(copy?'復元した作品':'変更した作品',700,518,28,T)}
  if(!copy)tap(661,290,3.22)
  break}
 case 175:{
  for(let i=0;i<2;i++){
   const x=256+i*448;grid(x-178,111,356,334)
   if(i&&t>2.61)rect(x-178,111,356,334,W)
   bird(x,263,1.13);key(i?'JPEG':'PNG',x,520,t>(i?2.61:1.12))
   tap(x,518,i?2.48:.99)
  }break}
 case 176:{
  sea(223,265,1.05);key('PSD',223,495,t>1.31);tap(223,495,1.18);arrow(477,266)
  if(t>1.31){
   const d=e(2.64,.92)
   sea(713,261+97*d,.92,O,0)
   boat(689,273-114*d,.86)
   if(t>3.6){txt('帆船',850,117,26);txt('海',849,521,26)}
  }break}
 case 178:{
  obj(56,86,1,stickers)
  const f=v=>[250+194*v,300+194*v];frame(250,300,194*u(.5,1.1),194*u(.5,1.1))
  drag(.5,1.6,f);arrow(509,301);key('選択範囲',735,493,t>2.59);tap(734,492,2.46)
  if(t>2.59){grid(592,116,286,286);petals(735,259,1.18,6,T)}break}
 case 181:case 182:{
  const rec=id===181
  key(rec?'記録':'再生',203,100,t>.85&&t<4.32);tap(203,98,.71)
  const a=t>1.7,b=t>3.06
  if(rec){if(t>.85&&t<4.32)dot(90,96,11,O);key('停止',755,100,t>4.32);tap(757,99,4.18)}
  if(!rec||a)key('左右反転',206,259,a,214)
  if(!rec||b)key('上下反転',206,357,b,214)
  obj(651,319,1,()=>{g.scale(a?-1:1,b?-1:1);if(rec)sea(0,0,1.13);else bird(0,0,1.43,S)})
  if(t>4.4)check(203,466);break}
 case 184:{
  key('PNG',484,71,t>1.11);tap(484,71,.98)
  for(let i=0;i<3;i++){
   const x=175+305*i,a=1.28+.48*i;sea(x,250,.73,[T,O,A][i])
   tap(x,242,a);if(t>a+.12)check(x,398)
  }key('一括出力',480,502,t>3.62);tap(478,501,3.5)
  if(t>3.62)for(let j=0;j<3;j++)txt((j+1)+'.png',175+305*j,111,23,T)
  break}
 case 185:{
  const n=Math.min(3,Math.floor((t<3?t:1.35*(t-3))*1.42))
  sea(482,215,1.23,O,n+1)
  for(let i=0;i<4;i++){sea(225+i*171,467,.42,O,i+1);if(i===n)frame(147+i*171,401,156,132)}
  if(t<3)dot(110,73,16,O);else path([[90,52],[90,96],[128,74]],A)
  break}
 }
 if(acts.length)gesture(t,acts,.42)
}
