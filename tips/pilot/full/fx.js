// Geometric sketchbook. Filters and paint are evaluated by the recording build, never by a mock effect.
(() => {
const W=500,night='#242443',blue='#395bc1',fire='#f3514a',lemon='#ffb822',aqua='#12a6a0',paper='#fff9ee',mint='#89dec9',lilac='#8e7dd9',fog='#f7f7f5';
const tau=Math.PI*2,clamp=x=>Math.max(0,Math.min(1,x)),ease=x=>clamp(x)**2*(3-2*clamp(x))
function board(w=W,h=W){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
function tools(g){
 const rect=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)}
 const oval=(x,y,r,c,ry=r,a=0)=>{g.fillStyle=c;g.beginPath();g.ellipse(x,y,r,ry,a,0,tau);g.fill()}
 const line=(path,c=night,width=6)=>{g.lineJoin=g.lineCap='round';g.strokeStyle=c;g.lineWidth=width;g.stroke(new Path2D(path))}
 const path=(p,c)=>{g.fillStyle=c;g.fill(new Path2D(p))}
 const label=(s,x,y,size=31,c=night)=>{g.textAlign='center';g.textBaseline='middle';g.font='600 '+size+'px "Noto Sans CJK JP",sans-serif';g.fillStyle=c;g.fillText(s,x,y)}
 const ramp=(x,y,u,v,...colors)=>{const a=g.createLinearGradient(x,y,u,v);colors.forEach((c,i)=>a.addColorStop(i/(colors.length-1),c));return a}
 const bud=(x,y,r,c,n=5)=>{g.save();g.translate(x,y);for(let j=0;j<n;j++){oval(0,-r*.58,r*.35,c,r*.52);g.rotate(tau/n)}oval(0,0,r*.25,lemon);g.restore()}
 const spark=(x,y,r,c=lemon)=>{g.save();g.translate(x,y);g.scale(r,r);path('M0 -1Q.08 -.08 1 0Q.08 .08 0 1Q-.08 .08 -1 0Q-.08 -.08 0 -1Z',c);g.restore()}
 const face=(x,y,d)=>{for(let s of [-1,1]){oval(x+d*s,y,10,night,15);oval(x+d*s-2,y-6,3,'white');oval(x+1.35*d*s,y+30,20,'#ff9280',10)}line('M'+(x-17)+' '+(y+23)+'q17 20 34 0',night,6)}
 return {rect,oval,line,path,label,ramp,bud,spark,face}
}
function paintScene(id){
 const c=board(),g=c.getContext('2d'),{rect,oval,line,path,label,ramp,bud,spark,face}=tools(g),bg=v=>rect(0,0,W,W,v)
 function fox(){
  path('M80 303L97 82L226 178L274 178L403 82L420 303Q250 555 80 303Z','#da572f')
  path('M114 207L122 133L179 184 M386 207L378 133L321 184',night)
  oval(250,268,175,'#ff8535',138);path('M76 260Q225 235 250 336Q275 235 424 260Q419 394 250 414Q81 394 76 260',paper)
  for(let x of [182,318])oval(x,248,10,night,17)
  oval(250,310,17,night,13);line('M224 338Q246 348 250 317Q254 348 276 338',night,6)
  bud(324,147,42,'#fbccdd');spark(414,370,32,mint);spark(62,199,24,lemon)
 }
 function hills(){
  bg(ramp(0,0,0,310,'#4051af','#f5959c','#fce997'))
  oval(290,178,89,'#fff7ba')
  for(let i=0;i<10;i++)oval((62+i*133)%524,90+32*Math.sin(11*i),25+17*Math.cos(i),'#fff8e966',4)
  path('M0 168L100 237L190 201L280 242L461 156L500 173V500H0','#7e6aa5')
  path('M0 263L84 245L240 290L500 193V500H0','#454882')
  rect(0,280,500,220,ramp(0,280,0,500,'#efb595','#655fab','#24335a'))
  for(let i=0;i<86;i++)oval(291+((i*97)%129-65)*(.55+i/120),283+2*i,2+i%21,'#fff7c170',1.5)
  for(let x of [10,60,111,392,447,499]){let y=114+Math.sin(x*.13)*62;for(let j=0;j<6;j++)path('M'+x+' '+(y+52*j)+'l'+(-25-j*8)+' 117h'+(50+j*16)+'Z',night);rect(x-5,y+170,10,250,night)}
  path('M0 290Q120 334 188 435L358 410Q400 308 500 274V500H0',night)
 }
 function fleet(){
  bg(ramp(0,0,0,350,'#67bfdf','#fff2cd'))
  oval(365,113,70,'#ffe99b')
  for(let i=0;i<6;i++){let x=56+i*32,y=110+Math.sin(i)*29;line('M'+x+' '+y+'q9 -6 14 4q4 -12 16 -8',night,3)}
  rect(0,294,500,206,ramp(0,294,0,500,'#31c6c2','#325087'))
  path('M69 350H429L388 396H127Z',night);path('M90 366H415L407 377H108Z',fire)
  rect(234,71,9,286,night);path('M225 95L100 334H225Z M255 103V334H411Z',paper);path('M255 103V334H411Z',fire)
  path('M243 72V105L310 90Z',lemon)
  for(let i=0;i<28;i++)oval((i*167)%542,402+(i*13)%98,32,'#b8f1ec',2)
 }
 function garden(){
  bg('#ffebcc')
  for(let i=0;i<8;i++){
   const x=20+i*65,y=126+104*Math.sin(i*5)+95
   line('M'+x+' '+y+'q-23 160 13 395','#56957c',12)
   oval(x-19,y+146,57,'#77baa0',18,.7);oval(x+29,y+83,49,'#0d7567',18,-.85)
   bud(x,y,42+i%3*14,[fire,'#ff796f',paper,'#ebc7cc','#a586c9','#d6224e','#ffbb4d','#67ccbf'][i],6)
  }
 }
 function cat(){
  path('M110 238L106 83L219 151Q250 145 281 151L394 83L390 238Q466 402 251 410Q34 402 110 238Z','#ffc95f')
  path('M140 175L139 133L176 158 M360 175L361 133L324 158','#f68f7d')
  for(let x of [222,250,278])oval(x,178,9,'#ab6423',24)
  oval(250,291,63,paper,46);face(250,252,78)
  for(let j=0;j<3;j++)for(let d of [-1,1])line('M'+(250+120*d)+' '+(270+j*21)+'l'+d*63+' '+(j-1)*19,night,6)
  spark(63,150,29,mint);spark(423,385,30,fire)
 }
 function moth(){
  for(let d of [-1,1]){
   g.save();g.translate(250,260);g.scale(d,1)
   oval(93,-52,128,night,72,-.79);oval(88,64,101,night,62,.6)
   oval(98,-56,106,fire,50,-.79);oval(84,68,78,lemon,44,.6)
   for(let j=0;j<5;j++)oval(150-j*22,-105+j*22,9+j,paper)
   oval(105,84,29,night);oval(105,84,18,aqua);line('M0 -53Q20 -148 62 -146',night,7);oval(64,-146,10,night)
   g.restore()
  }
  oval(250,262,18,night,103);oval(250,183,22,night)
 }
 function medallion(){
  oval(250,250,193,'#eeae42');oval(250,250,167,'#ffe0a1');oval(250,250,153,'#f2bb64')
  for(let i=0;i<12;i++)oval(250+180*Math.cos(i*tau/12),250+180*Math.sin(i*tau/12),6,'#fff3b5')
  path('M287 113L286 198L380 209L310 272L330 364L249 316L170 364L190 272L120 209L214 198Z','#fff3b5')
 }
 function berries(){
  bg('#c4ede0')
  line('M145 323Q220 272 258 99Q350 162 337 324','#1d604e',13)
  oval(313,93,94,'#188674',30,-.44)
  oval(196,120,80,'#37ab83',23,.29)
  for(let x of [152,344]){oval(x,325,93,'#ec363c');oval(x-37,287,27,'#fff3e6',13,-.7)}
 }
 switch(id){
 case 104:case 114:case 120:case 190:hills();break
 case 113:fleet();bg('#0d153384');break
 case 116:case 119:case 122:fleet();break
 case 115:case 126:garden();break
 case 117:case 118:berries();break
 case 109:case 112:case 129:fox();break
 case 111:case 121:case 127:case 132:cat();break
 case 124:case 128:case 130:moth();break
 case 131:medallion();break
 case 125:case 191:{
  bg('#ffefcd');bud(255,232,118,fire,7)
  line('M254 353Q271 423 245 500',aqua,11);oval(314,394,74,aqua,21,-.47)
  for(let j=0;j<50;j++)oval(13+j*117%469,19+j*71%450,1+j%2,night)
  break
 }
 case 133:{
  bg(ramp(0,0,0,500,'#5c89ab','#d4ebe0'));for(let i=0;i<9;i++)oval(48+i*51,91+Math.sin(i*77)*27,50,'#f4f1d6b8',7)
  oval(113,137,55,'#fff8af')
  path('M0 351Q220 218 500 346V500H0','#79b458');path('M0 325Q310 503 500 303V500H0','#127673')
  for(let j=0;j<19;j++)bud(j*127%500,413+j*73%100,7+j%12,paper,5)
  line('M315 175L330 196L314 225L339 244L320 268',night,10);break
 }
 }
 return c
}
const read=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data
function write(data,w=W,h=W){const c=board(w,h);c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data),w,h),0,0);return c}
function step(kind,values,resource){return {...window.tipStep(kind),values,...(resource?{resource}:{})}}
function apply(c,...steps){return write(window.tipFX(read(c),W,W,steps,null))}
function mapTone(c,colors){
 const data=read(c),ink=colors.map(h=>[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)))
 for(let i=0;i<data.length;i+=4){
  const u=(data[i]*.2126+data[i+1]*.7152+data[i+2]*.0722)/255*(ink.length-1),j=Math.min(ink.length-2,Math.floor(u))
  for(let k=0;k<3;k++)data[i+k]=ink[j][k]+(ink[j+1][k]-ink[j][k])*(u-j)
 }
 return write(data)
}
function lut(colors,name){return step('lut',[],{kind:'colorTable',name,size:colors.length/3,dimension:1,min:[0,0,0],max:[1,1,1],bytes:btoa(String.fromCharCode(...colors))})}
function displace(){
 const b=[];for(let y=0;y<32;y++)for(let x=0;x<32;x++)b.push(Math.round(128+117*Math.sin(y*.65)),Math.round(128+94*Math.cos(x*.4)))
 return step('displace',[35,13,0,0],{kind:'displacement',name:'ripple',width:32,height:32,bytes:btoa(String.fromCharCode(...b))})
}
function difference(c,d,pink){
 const src=read(c),out=read(d)
 for(let i=0;i<src.length;i+=4){
  let change=Math.abs(src[i+3]-out[i+3])
  for(let j=0;j<3;j++)change=Math.max(change,Math.abs(src[i+j]*src[i+3]-out[i+j]*out[i+3])/255)
  if(pink){if(change>0)src.set([255,45,140,255],i)}
  else{src.fill(change*3,i,i+3);src[i+3]=255}
 }
 return write(src)
}
function samples(id){
 let src=paintScene(id)
 const stack=[],add=(name,...steps)=>stack.push([name,steps[0]?.getContext?steps[0]:apply(src,...steps)])
 const border=step('outline',[11,0xffffff,0,100]),shadow=step('shadow',[16,17,16,0x111635,0,75]),glow=step('glow',[39,0xffdb4b,0,99])
 const med=step('median',[3,30,1]),gray=step('grayscale',[0,0,0,0,0,0,0,0xa97c50]),edges=step('edges',[21,250,0x353454,1])
 let backing='#ffffff'
 switch(id){
 case 104:
  src=apply(src,gray)
  add('夕焼け',mapTone(src,['26152f','9b3643','f57636','ffe59a']))
  add('夕暮れ',mapTone(src,['232037','b55352','fff0ac']))
  add('青灰',mapTone(src,['111b2b','627e93','dce7f1']));break
 case 109:
  backing='#363967'
  add('縁取り',border);add('＋ 光彩',border,glow);add('光彩 オフ',border);break
 case 111:{
  backing='#caddf7';const filtered=apply(src,border)
  add('適用後',filtered);add('変更予定',difference(src,filtered,true));add('変更された画素',difference(src,filtered,false));break
 }
 case 112:
  backing='#cce8dd';add('影',shadow);add('元の層',shadow);add('固定コピー',shadow);break
 case 113:
  add('明るさ +32',step('brightness',[32,0,0]));add('露出 +1 EV',step('exposure',[1,0,1]));add('レベル',step('levels',[20,173,1.15,0,255,0]));break
 case 114:
  for(let j=0;j<=12;j++)add(j,step('curves',[0,64,64,128,128+5*j,192,192]));break
 case 115:
  add('彩度 −70',step('hue',[0,-70,0,0]));add('彩度 +60',step('hue',[0,60,0,0]));add('自然な彩度',step('vibrance',[90,0]));break
 case 116:
  for(let j=-10;j<=10;j++)add(j,step('temperature',[10*j,0]));break
 case 117:
  add('赤  →  黄',step('selective',[1,0,-77,22,0,1]));add('赤  →  桃',step('selective',[1,0,2,-78,0,1]));add('赤  →  濃い赤',step('selective',[1,0,0,0,26,1]));break
 case 118:
  add('白黒',gray);add('赤の明るさ',step('grayscale',[120,0,0,0,0,0,0,0xa97c50]));add('色を付ける',step('grayscale',[60,0,0,0,0,0,1,0x905729]));break
 case 119:
  add('4 段階',step('posterize',[4,0,0]));add('二値化',step('threshold',[168,0,0x1e2c53,0xffebbb]));add('色を反転',step('invert',[0,0]));break
 case 120:
  add('honey.cube',lut([19,7,13,197,93,43,255,233,160],'honey.cube'))
  add('ice.cube',lut([5,30,67,35,174,220,185,248,252],'ice.cube'))
  add('plum.cube',lut([31,16,59,207,93,199,245,194,211],'plum.cube'));break
 case 121:
  add('半径 6 px',step('gaussian',[6,1]));add('半径 38 px',step('gaussian',[38,1]));add('ボックス・横',step('box',[52,0,0,1]));break
 case 122:
  add('移動 0°',step('motion',[82,0,1,1]));add('回転',step('radial',[61,50,54,1,8]));add('ズーム',step('radial',[72,50,54,0,8]));break
 case 124:
  {const g=src.getContext('2d');g.globalCompositeOperation='destination-over';g.fillStyle=paper;g.fillRect(0,0,W,W)}
  src=apply(src,step('gaussian',[6,0]))
  add('シャープ',step('sharpen',[300,3,0]));add('アンシャープ',step('unsharp',[260,10,3,0]));add('細部を抽出',step('highPass',[24,128,0]));break
 case 125:
  add('ノイズ',step('noise',[55,0,0,2,6]));add('メディアン',step('median',[3,28,0]));add('孤立した点だけ',med);break
 case 126:
  add('モザイク',step('mosaic',[31,31,1,0,0,0]));add('オフセット',step('offset',[143,-85,0,0]));add('画像でずらす',displace());break
 case 127:
  src=apply(src,gray)
  add('間隔 9 px',step('halftone',[9,0,0x282343,1]));add('間隔 19 px',step('halftone',[19,0,0x282343,1]));add('角度 45°',step('halftone',[19,45,0x282343,1]));break
 case 128:
  add('線画抽出',edges);add('＋ 色の変更',edges,step('recolor',[0xe34a29,0,200]));add('線の色',edges,step('recolor',[0x0f8599,0,200]));break
 case 129:
  backing='#36366c';add('縁取り',border);add('影',shadow);add('光彩',glow);break
 case 130:
  add('0　単色',step('overlay',[0,0x2e388f,0xfc72a1,0,10,100]));add('1　グラデ',step('overlay',[1,0x2e388f,0xfc72a1,40,10,100]));add('2　縞',step('overlay',[2,0x2e388f,0xfc72a1,40,17,100]));break
 case 131:
  add('光 45°',step('emboss',[45,6,100,0]));add('光 −135°',step('emboss',[-135,6,100,0]));add('元の色を残す',step('emboss',[-135,6,144,1]));break
 case 132:
  backing='#266688';add('透明度を保つ',step('gaussian',[49,1]));add('オフ',step('gaussian',[49,0]));add('オン',step('gaussian',[49,1]));break
 case 190:
  add('月夜',mapTone(src,['070d20','1c3159','5681a8','f3f4d2']))
  add('青橙',mapTone(src,['08202d','146171','c88351','fff0c0']))
  add('朝焼け',mapTone(src,['20183c','754978','ff9680','fff3b5']));break
 case 191:{
  const clean=apply(src,med)
  add('変更予定',difference(src,clean,true));add('変更された画素',difference(src,clean,false));add('適用後',clean);break
 }
 }
 return {src,stack,backing}
}
function showFX(g,id,t,gestures,material){
 const {src,stack,backing}=material,{rect,line,oval,label,ramp,path}=tools(g)
 const actions=[]
 const tile=(c,x,y,w)=>{rect(x,y,w,w,backing);g.drawImage(c,x,y,w,w)}
 const u=(a,b)=>ease((t-a)/(b-a)),start=.75,at=i=>start+1.78*i,idx=[0,1,2].filter(i=>t>=at(i)).length-1

 g.save()
 if(id===114){
  const p=u(.7,2.6)-u(3.2,4.8)*.75,j=Math.round(12*p)
  tile(stack[j][1],27,40,515)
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
  tile(stack[Math.round(p*20)][1],24,44,512)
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
   g.drawImage(idx<0?src:stack[idx][1],sx-10,sy-10,20,20,lx-83,ly-83,166,166)
   g.restore();g.beginPath();g.arc(lx,ly,83,0,tau);g.lineWidth=5;g.strokeStyle=night;g.stroke()
   line('M215 231L262 278',night,12)
  }
  if(id===191&&idx===0){
   for(let i=2;i<8;i++){const x=26+(13+i*117%469)*1.052,y=37+(19+i*71%450)*1.052;g.beginPath();g.strokeStyle='#e71d6b';g.lineWidth=3;g.arc(x,y,14+2*Math.sin(7*t),0,tau);g.stroke()}
  }
 }
 gestures(t,actions,.46);g.restore()
}
function geometric(g,id,t,gestures){
 const {rect,path,oval,line,label,spark,bud,ramp}=tools(g),p=(a,b)=>ease((t-a)/(b-a)),actions=[]
 const tap=(a,x,y)=>actions.push([a,a+.15,[x,y]])
 const button=(s,x,y,on=false,w=248)=>{
  rect(x-w/2,y-35,w,70,on?'#e6eafa':'white');label(s,x,y,s.length>8?26:31,on?blue:night)
  if(on)rect(x-w/2,y+34,w,5,blue)
 }
 const check=(x,y,on)=>{rect(x,y,40,40,on?blue:'#dcdfe8');if(on)line('M'+(x+7)+' '+(y+20)+'l8 9 17 -20','white',6)}
 if(id===97){
  const k=p(3.65,4.94),cx=345+64*k,cy=215-25*k
  rect(30,44,500,500,night);oval(260,280,163,lemon)
  g.globalAlpha=.58+.42*p(.8,1.2)
  oval(cx,cy,144,t<.8?mint:night);g.globalAlpha=1
  if(t<1.9||t>=3.18&&t<5.16){
   g.setLineDash([7,8]);g.strokeStyle='white';g.lineWidth=3;g.beginPath();g.arc(cx,cy,144,0,tau);g.stroke();g.setLineDash([])
   oval(cx,cy,11,paper)
  }
  for(const [x,y,r] of [[95,115,36],[450,425,42],[131,474,20],[405,310,22]])spark(x,y,r,paper)
  button('重なる部分を引く',738,143,t>=.8,326);button('2つの形を組み合わせる',738,294,t>=1.9,330)
  button('演算前の形を直す',738,446,t>=3.18,326)
  tap(.8,683,141);tap(1.9,674,297);tap(3.18,765,451)
  actions.push([3.65,4.94,q=>[345+64*q,215-25*q]])
 }else if(id===98){
  rect(43,33,456,530,'#fcf0cf');oval(161,117,53,fire)
  path('M43 457L157 414L225 447L415 384L499 441V563H43','#6fb3bc')
  path('M43 439L177 461L310 445L499 501V563H43','#30718a')
  for(let i=0;i<18;i++)oval(60+23*i,496+Math.cos(13*i)*22,17,'#afd9d6',2.6)
  if(t<.76)label('冬の海 12月',271,264,55)
  else{
   const dy=65+13*p(3.6,4.74)
   for(const [i,s] of [...'冬の海'].entries())label(s,371,116+i*dy,57)
   if(t>=2.1)label('12',288,124,44);else{label('1',288,124,42);label('2',288,189,42)}
   label('月',288,124+(t>=2.1?dy:2*dy),53)
  }
  button('縦書き',711,137,t>=.76)
  check(553,256,t>=2.1);label('2桁数字を横に並べる',752,277,28)
  label('文字間隔',710,403,28);rect(571,459,283,7,'#cecfda');oval(626+159*p(3.6,4.74),462,17,blue)
  tap(.76,698,140);tap(2.1,572,273);actions.push([3.6,4.74,q=>[626+159*q,462]])
 }else if(id===100){
  const baked=t>=3.25
  for(let i=0;i<2;i++){
   const x=253+i*454
   rect(x-196,63,392,312,i?'#e3f0ee':'#ffe9d2')
   for(let j=0;j<6;j++)spark(x-156+j*62,108+Math.sin(2*j)*17,12,i?blue:fire)
   label(i?'春色':t<1.55?'春色':'夏色',x,221,99,i?'#237c7b':night)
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
  const grad=i===3?g.createConicGradient(0,x,y):i===1?g.createRadialGradient(x,y,0,x,y,r):g.createLinearGradient(x-r,y,x+r,y)
  grad.addColorStop(0,i===2?lemon:blue)
  if(i===2)grad.addColorStop(.5,blue)
  grad.addColorStop(1,lemon)
  rect(36,42,497,504,paper);oval(x,y,r,grad)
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
  rect(44,57,465,484,sky(0,57,0,511));oval(304,358,90,'#fff7cf')
  path('M44 414L103 443L181 396L327 457L455 409L509 427V541H44','#625886')
  path('M44 459L199 493L296 475L415 447L509 462V541H44',night)
  button('色を追加',724,106,t>=.73)
  rect(562,240,342,51,sky(562,0,904,0))
  for(const [u,c] of [[0,'#454992'],[1,'#fff2ad'],...(t>=.73?[[m,mid]]:[])]){oval(562+342*u,291,24,night);oval(562+342*u,291,19,c)}
  ;['#ffbe58','#fa7c66','#a4ddcd','#9c6abb'].forEach((c,j)=>oval(602+89*j,448,34,c))
  tap(.73,707,110);tap(1.55,691,448);actions.push([2.3,3.9,q=>[733+75.24*q,291]])
 }else if(id===103){
  const k=[1.17,2.58,4.1].filter(a=>t>=a).length
  function shell(follow){
   // The source is an asymmetric heart mask. Follow mode samples inward from every edge.
   const shape=new Path2D('M274 487C240 455 69 341 73 202C80 79 218 83 271 167C363 37 504 116 480 252C461 347 378 419 274 487Z')
   if(!follow){g.fillStyle=ramp(73,0,480,0,'#d13467','#ff9365','#fffb89');g.fill(shape);return}
   if(!heart){
    heart=board(560,600);const h=heart.getContext('2d')
    h.save();h.clip(shape);h.fillStyle='#fffb89';h.fill(shape);h.lineJoin='round'
    for(let j=54;j>0;j--){
     h.strokeStyle='rgb('+[209+46*j/54,52+199*j/54,103+34*j/54].join(',')+')'
     h.lineWidth=j*4;h.stroke(shape)
    }
    h.restore()
   }
   g.drawImage(heart,0,0)
  }
  rect(35,53,490,494,'#eae5db')
  shell(false)
  if(k>0){g.save();if(k===1){g.beginPath();g.rect(280,50,250,499);g.clip()}shell(true);g.restore()}
  if(k===1)line('M280 63V538','white',4)
  button('通常',732,122,k===0);button('左右で比較',732,229,k===1);button('形状に沿う候補',732,336,k===2,300)
  check(570,442,k===3);label('候補を採用する',754,463,34)
  tap(1.17,684,229);tap(2.58,684,336);tap(4.1,589,462)
 }else if(id===189){
  const u=p(2.09,3.48),picked=t>=.88,repeat=t>=4.13
  rect(31,47,518,508,'#ffe8ce')
  for(let j=0;j<8;j++){
   const a=tau*j/8,x=290+136*Math.cos(a),y=301+136*Math.sin(a)
   const b=j,hot=(repeat&&(b===0||b===1||b===7||b===4))||(picked&&!repeat&&j===0)
   oval(x,y,83,[fire,'#f16a4d',aqua,blue,fire,blue,aqua,'#f46143'][j],45,a)
   if(hot){g.beginPath();g.ellipse(x,y,83,45,a,0,tau);g.setLineDash([9,7]);g.lineDashOffset=-t*30;g.strokeStyle=night;g.lineWidth=4;g.stroke();g.setLineDash([])}
  }
  oval(290,301,47,lemon)
  check(585,95,t<1.7);label('つながった部分だけ',785,116,28)
  label('色の許容範囲',742,232);rect(601,290,280,6,'#d5d5dd');oval(632+53*u,293,16,blue)
  button('色をタップして選ぶ',742,426,t>.48,356)
  tap(.41,740,435);tap(.88,424,296);tap(1.7,609,115);actions.push([2.09,3.48,q=>[632+53*q,293]]);tap(3.76,714,425);tap(4.13,422,299)
 }
 gestures(t,actions,.43)
}
function strokes(id){
 const out=[]
 for(let i=0;i<(id===133?1:id===108?2:3);i++){
  const width=id===108?636:id===133?500:286,height=id===108?226:id===133?500:352
  const src=id===133?paintScene(id):board(width,height),base=tools(src.getContext('2d'))
  let path=u=>[width*(.16+.68*u),height*(.5-.27*Math.sin(4*u+.71))]
  let recipe={color:[.16,.38,.93],size:75,pigment:.56,strength:.85,water:.42}
  if(id===105){
   base.rect(0,0,143,352,'#ffbb38');base.rect(143,0,143,352,'#19acb3')
   path=u=>[69+149*u,237-147*u]
   Object.assign(recipe,{color:[.66,.17,.71],mode:['blur','smudge','mix'][i],pickup:.7,retention:.7,size:124,strength:.98,pigment:i===2?.37:0})
  }else if(id===106){
   Object.assign(recipe,{mode:'water',water:[.2,.9,.9][i],pigment:[.82,.46,.46][i],diffusion:[.2,.86,.86][i],edge:[.03,.03,1][i],absorb:.22,size:89})
  }else if(id===107){
   Object.assign(recipe,{color:[.07,.57,.5],mode:'water',grain:[.05,.97,.97][i],paperScale:[2,2,12][i],water:.59,absorb:.64,size:90})
  }else if(id===108){
   base.rect(Math.floor(width*.18),0,Math.ceil(width*.31),height,'rgba(221,135,65,.91)')
   path=u=>[width*(.08+.84*u),height*(.5-.18*Math.sin(tau*u))]
   Object.assign(recipe,{mode:'mix',size:90,color:[.18,.22,.7],pigment:i?.89:.12,pickup:.79,retention:.62,strength:.81})
  }else{
   path=u=>[322,173+97*u]
   Object.assign(recipe,{mode:'clone',size:87,strength:1,edge:.68})
  }
  const points=Array.from({length:61},(_,i)=>{const [x,y]=path(i/60);return {x,y,pressure:.91,t:i*11}})
  const patch={area:{width,height,x:0,y:0},pixels:read(src)}
  const result=window.tipWet({destination:patch,reference:id===133?patch:null,selection:null,points,offset:{x:-94,y:0},alphaLocked:false,settings:{...window.tipWetDefaults,...recipe,color:recipe.color.map(v=>Math.round(v*255))}})
  out.push([src,write(result.pixels,width,height),path])
 }
 return out
}
function showWet(g,id,t,gestures,m){
 const {rect,oval,line,label}=tools(g),actions=[]
 const paint=(i,x,y,a,d,scale=1)=>{
  const [src,result,curve]=m[i],q=clamp((t-a)/d)
  const path=u=>{const [px,py]=curve(u);return [x+px*scale,y+py*scale]}
  const [px,py]=path(q),w=src.width*scale,h=src.height*scale
  rect(x,y,w,h,'white');g.drawImage(src,x,y,w,h)
  if(q>0){
   g.save();g.beginPath()
   if(q===1)g.rect(x,y,w,h)
   else if(id===133)g.rect(x,y,w,py-y+20)
   else g.rect(x,y,px-x+31,h)
   g.clip();g.drawImage(result,x,y,w,h);g.restore()
  }
  actions.push([a,a+d,path])
 }
 if(id===133){
  rect(39,48,500,500,paper)
  paint(0,39,48,2.54,1.86)
  label('クローン',754,115,35,t>.32?blue:night);label('元を指定',754,217,35,t>.92&&t<2?blue:night)
  if(t>.92&&t<2.17)rect(642,267,220,5,blue)
  const mark=(x,y)=>{oval(x,y,18,night);oval(x,y,12,paper);oval(x,y,8,blue)}
  if(t>1.65&&t<4.73)mark(267,221+97*clamp((t-2.54)/1.86))
  if(t>2.54&&t<4.4){
   const y=221+97*((t-2.54)/1.86)
   g.setLineDash([5,8]);line('M287 '+y+'H344','white',4);g.setLineDash([])
  }
  rect(627,320,242,112,'white')
  g.drawImage(m[0][0],283,140,80,150,639,329,63,94);g.drawImage(m[0][1],283,140,80,150,791,329,63,94)
  line('M723 379H770M753 362L770 379L753 396',night,5)
  actions.unshift([.32,.47,[732,114]],[.92,1.08,[715,216]],[1.65,1.8,[267,221]])
 }else if(id===108){
  const q=ease((t-2.13)/1.35),p=t>4.6?0:q
  label('混色の試し描き',480,72,30)
  paint(0,162,138,.5,1.32)
  if(p){g.globalAlpha=p;rect(162,138,636,226,'white');g.drawImage(m[1][1],162,138);g.globalAlpha=1}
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
let previous=0,material,heart
window.demoFx=(g,id,t,gesture)=>{
 const wet=id===133||id>=105&&id<=108
 const illustration=id<=103||id===189
 if(id!==previous){
  material=illustration?null:wet?strokes(id):samples(id)
  previous=id
 }
 g.save();g.fillStyle=fog;g.fillRect(0,0,960,600)
 if(illustration)geometric(g,id,t,gesture)
 else if(wet)showWet(g,id,t,gesture,material)
 else showFX(g,id,t,gesture,material)
 g.restore()
}
})()
