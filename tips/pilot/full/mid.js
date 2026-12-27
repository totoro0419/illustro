// Schematic demonstrations follow the recorded tool paths. Blend samples use
// the exact CPU compositing function from the editor, once per input / mode.
(()=>{
const samples=new Map();
window.demoMid=(g,id,t,gesture)=>{
 const ink='#24274b',sky='#c4e4ec',sea='#29999e',mint='#80cdb6',warm='#f9ac44',red='#ef6954',blue='#495fc2',wine='#9d4756',bg='#f7f7f5',white='#fff',muted='#747785',line='#d9dde1',tau=Math.PI*2;
 const u=(a,b,d=t)=>Math.max(0,Math.min(1,(d-a)/(b-a))),smooth=x=>x*x*(3-2*x),q=(a,b)=>smooth(u(a,b)),lerp=(a,b,x)=>a+(b-a)*x;
 const box=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)},dot=(x,y,r,c)=>{g.beginPath();g.arc(x,y,r,0,tau);g.fillStyle=c;g.fill()};
 const oval=(x,y,w,h,c)=>{g.beginPath();g.ellipse(x,y,w,h,0,0,tau);g.fillStyle=c;g.fill()};
 const outline=(p,c=ink,w=5)=>{g.strokeStyle=c;g.lineWidth=w;g.stroke(p)};
 const shape=(p,c)=>{g.fillStyle=c;g.fill(typeof p==='string'?new Path2D(p):p)};
 const path=(a,close=false)=>{const p=new Path2D();for(const [x,y] of a)p.lineTo(x,y);if(close)p.closePath();return p};
 const draw=(a,c=ink,w=6)=>outline(path(a),c,w),poly=(a,c)=>shape(path(a,true),c);
 const label=(s,x,y,size=29,c=ink)=>{g.fillStyle=c;g.textAlign='center';g.textBaseline='middle';g.font='bold '+size+'px "Noto Sans CJK JP", sans-serif';g.fillText(s,x,y)};
 const at=(x,y,f,k=1,r=0)=>{g.save();g.translate(x,y);g.rotate(r);g.scale(k,k);f();g.restore()};
 const fade=(v,f)=>{g.save();g.globalAlpha*=v;f();g.restore()};
 const clip=(p,f)=>{g.save();g.clip(p);f();g.restore()};
 const circ=(x,y,r)=>{const p=new Path2D();p.arc(x,y,r,0,tau);return p};
 const rect=(x,y,w,h)=>{const p=new Path2D();p.rect(x,y,w,h);return p};
 const ants=(p,c=ink,w=4)=>{g.save();outline(p,white,w);g.setLineDash([10,10]);g.lineDashOffset=-t*20;outline(p,c,w);g.restore()};
 const control=(x,y)=>{dot(x,y,13,blue);dot(x,y,8,white)};
 const trail=(f,a,b,c=ink,w=9)=>{if(t<a)return;const k=q(a,b);draw(Array.from({length:Math.ceil(k*100)+1},(_,i)=>f(Math.min(i/100,k))),c,w)};
 const drag=(x,y,X,Y)=>v=>[lerp(x,X,v),lerp(y,Y,v)];
 const actions=[],tap=(x,y,a)=>actions.push([a,a+.18,[x,y]]);
 function tabs(names,times,cy=513,width=840,selected=null){
  const dw=width/names.length,x0=(960-width+dw)/2;
  const j=selected??times.findLastIndex(n=>t>=n);
  for(const [i,s] of names.entries()){
   const x=x0+i*dw;
   label(s,x,cy,Math.min(32,(dw-10)/s.length),i===j?ink:muted);
   if(i===j)box(x-dw*.41,cy+28,dw*.82,6,blue);
   if(times[i]!=null&&times[i]>0&&times[i]<6)tap(x,cy+10,times[i]);
  }
  return j;
 }
 function flower(x,y,r,c=red){
  at(x,y,()=>{for(let i=0;i<6;i++)at(0,0,()=>oval(0,-.53*r,.32*r,.47*r,c),1,tau*i/6);dot(0,0,r*.3,warm)})
 }
 function fox(parts=[1,1,1]){
  if(parts[0]){
   poly([[-153,-163],[-72,-124],[-33,-72],[98,-130],[153,-163],[145,10],[0,128],[-145,10]],warm);
   poly([[-139,-139],[-85,-101],[-137,-64]],red);poly([[139,-139],[85,-101],[137,-64]],red);
   oval(0,8,154,122,warm);
   shape('M-154 9 Q-58 8 0 74 Q58 8 154 9 Q131 118 0 130 Q-131 118 -154 9','#fff5d6')
  }
  if(parts[1]){for(let s of [-1,1]){oval(s*63,-8,9,15,ink);oval(s*93,18,17,9,red)}
   oval(0,56,22,16,ink);draw([[0,60],[0,82]],ink,5);outline(new Path2D('M-21 75 Q-12 95 0 82 Q12 95 21 75'),ink,5)}
  if(parts[2]){box(-102,112,205,39,sea);poly([[43,141],[83,141],[114,200],[63,190]],sea);for(let x=-77;x<99;x+=44)draw([[x,116],[x-15,146]],mint,9)}
 }
 function eye(x,y,on=true){
  at(x,y,()=>{outline(new Path2D('M-23 0 Q0 -29 23 0 Q0 29 -23 0 Z'),on?ink:muted,4);dot(0,0,8,on?ink:muted);
   if(!on)draw([[-16,-17],[16,17]],muted,5)})
 }
 function scene(night=false,X=0,shift=0){
  box(0,0,400,400,night?'#32305b':sky);dot(288+X,91,50,night?'#f9ecb2':warm);
  if(night){dot(307+X,77,43,'#32305b');for(let i=0;i<20;i++)dot((i*317)%388+5,10+i*37%136,2.2,white)}
  poly([[0,232],[0,187],[126,78],[309,232]],night?'#565587':mint);
  poly([[76,232],[204,113],[347,232]],night?'#474974':sea);
  poly([[180,232],[400,121],[400,232]],night?'#1f234b':'#3c6684');
  box(0,231,400,169,night?'#253f69':'#55b3c8');
  for(let i=0;i<7;i++)box(262+i%3*12,240+i*19,74-i*7,6,night?'#ede3b5':'#d4f2eb');
  at(123+shift,294,()=>{poly([[-85,0],[87,0],[63,28],[-60,28]],night?red:ink);poly([[-5,-125],[-5,-10],[-76,-10]],white);poly([[6,-101],[63,-10],[6,-10]],red)})
 }
 function stage(x,y,w,fn){at(x,y,()=>clip(rect(0,0,400,400),fn),w/400)}
 g.save();g.lineJoin='round';g.lineCap='round';box(0,0,960,600,bg);
 if(id===51){
  const mug=new Path2D('M306 136H635V334Q635 441 526 441H415Q306 441 306 334Z');
  outline(circ(650,255,76),warm,43);shape(mug,warm);
  const f=drag(188,294,761,404);
  clip(mug,()=>{trail(f,.75,2.48,red,101);trail(drag(761,404,174,419),2.6,3.66,red,97)});
  flower(470,220,60,white);
  const j=tabs(['クリップ','解除','クリップ'],[0,3.98,5.05]);
  if(j===1){draw([f(0),f(1) ],red,101);draw([[761,404],[174,419]],red,97)}
  actions.unshift([.75,2.48,f],[2.6,3.66,drag(761,404,174,419)]);
 }else if(id===52||id===53){
  const aperture=circ(475,231,179),jx=id===52?tabs(['選択範囲から作成','無効','有効'],[1.2,3.1,4.5]):tabs(['赤を重ねて見る','マスクだけ見る','反転'],[.55,2.2,4.12]);
  const art=()=>{box(199,32,562,404,sky);for(let i=0;i<9;i++)dot(220+i*61,408,19+i*5,mint);at(480,237,fox,1.02)};
  if(id===52){
   if(jx===1||jx===-1)art();else clip(aperture,art);
   if(jx===-1)ants(aperture);
  }else if(jx===1){box(199,32,562,404,'#14141a');shape(aperture,white)}
  else if(jx===2){art();shape(aperture,bg)}
  else{if(jx===0){art();fade(.52,()=>box(199,32,562,404,'#ff455d'))}clip(aperture,art)}
 }else if(id===54){
  const j=tabs(['内容','位置','不透明度'],[.35,2.06,3.74],506);
  const p=circ(477,241,179);shape(p,warm);
  const d=drag(206,288,739,316);
  if(j===2)clip(p,()=>trail(d,4.15,5.32,red,94));
  oval(407,218,12,20,ink);oval(547,218,12,20,ink);outline(new Path2D('M442 269Q477 308 512 269'),ink,9);
  if(j===0||j===1){
   const k=j===0?q(.81,1.78):q(2.49,3.36),[x,y]=j===0?d(k):drag(477,255,668,153)(k);
   dot(x-22,y-22,25,white);outline(circ(x-22,y-22,19),red,6);draw([[x-34,y-34],[x-10,y-10]],red,6)
  }
  actions.splice(1,0,[.81,1.78,d]);actions.splice(3,0,[2.49,3.36,drag(477,255,668,153)]);actions.push([4.15,5.32,d]);
 }else if(id>=55&&id<=57){
  const names=['マフラー','目・鼻','顔'];
  const hidden=id===55&&t>=3.4&&t<4.62,solo=id===56&&t>=3.6;
  const merged=id===57&&t>=1.5,grouped=id===55&&t>=2.3,search=id===56&&t>1;
  const piece=i=>()=>fox([i===2,i===1,i===0]);
  box(58,74,424,442,sky);if(!hidden)at(269,274,solo?piece(0):fox,1.04);
  if(grouped){
   box(523,54,388,73,white);eye(561,89,!hidden);
   box(607,74,44,30,warm);box(607,67,21,10,warm);label('きつね',747,88,26);
  }else if(search){box(523,54,388,73,white);outline(circ(558,85,14),ink,4);draw([[568,97],[583,111]],ink,5);label('マフラー'.slice(0,1+Math.floor(4*u(1,2.16))),730,89)}
  else if(merged){box(523,54,388,73,white);eye(561,89,t<3||t>4.5);at(637,87,fox,.18);label('統合コピー',785,88,25)}
  if(!merged&&!grouped&&!search)label(id===56?'名前で検索':'レイヤー',700,88);
  for(let i=0;i<3;i++){
   if(search&&i!==0)continue;
   const x=grouped?563:523,y=148+94*i;
   box(x,y,911-x,86,white);eye(x+41,y+43,!hidden);at(x+126,y+38,piece(i),.21);label(names[i],x+246,y+43,25);
   if(id===55&&!grouped&&t>.44+i*.54)outline(rect(x,y,911-x,86),blue,4);
  }
  if(id===55){for(let i=0;i<3;i++)tap(759,191+i*94,.44+i*.54);if(!grouped)label('グループ化',708,490);tap(717,493,2.3);tap(562,92,3.4);tap(562,92,4.62)}
  if(id===56){if(search)label('選択レイヤーだけ表示',715,302,27,solo?blue:ink);tap(712,97,.89);tap(759,190,2.64);tap(690,313,3.6)}
  if(id===57){if(!merged)label('統合コピー',709,490);tap(703,493,1.5);tap(561,89,3);if(t>3){outline(rect(523,148,388,274),sea,4);}tap(561,89,4.5)}
 }else if(id===58){
  const j=tabs(['昼','夜','昼'],[0,1.5,4]);stage(260,24,440,()=>scene(j===1))
 }else if(id>=60&&id<=66){
  const groups={
   60:[['lighten','比較（明）'],['screen','スクリーン'],['color-dodge','覆い焼きカラー']],
   61:[['darken','比較（暗）'],['color-burn','焼き込みカラー'],['linear-burn','焼き込み（リニア）']],
   62:[['soft-light','ソフトライト'],['hard-light','ハードライト'],['vivid-light','ビビッドライト'],['linear-light','リニアライト']],
   63:[['pin-light','ピンライト'],['hard-mix','ハードミックス'],['dissolve','ディザ合成']],
   64:[['difference','差の絶対値'],['exclusion','除外'],['subtract','減算'],['divide','除算']],
   65:[['hue','色相'],['saturation','彩度'],['color','カラー'],['luminosity','輝度']],
   66:[['normal','すべて'],['normal','暗い部分'],['normal','明るい部分']]
  },modes=groups[id],n=modes.length;
  const get=(index)=>{
   const key=id+':'+index;if(samples.has(key))return samples.get(key);
   const old=g,c=document.createElement('canvas');c.width=c.height=400;g=c.getContext('2d',{willReadFrequently:true});
   if(id===65){box(0,0,400,400,sky);at(200,188,fox,1.13)}else scene(id===60);
   const data=g.getImageData(0,0,400,400);
   if(index>=0){
    const mode=modes[index][0];g.clearRect(0,0,400,400);
    if(id===64)scene(false,0,36);
    else if(id===65)box(0,0,400,400,'#705fb0');
    else if(id===66)box(0,0,400,400,'#fb5872');
    else if(id===60){let grad=g.createRadialGradient(288,92,0,288,92,250);grad.addColorStop(0,'#ffdfb6');grad.addColorStop(1,'#ff842200');box(0,0,400,400,grad)}
    else if(id===63){poly([[0,44],[400,248],[400,390],[0,184]],red);poly([[0,212],[362,400],[280,400],[0,256]],'#2c38dd')}
    else if(id===62){const grad=g.createLinearGradient(0,0,350,200);grad.addColorStop(0,'#262768');grad.addColorStop(1,'#ffd38a');box(0,0,400,400,grad)}
    else{poly([[0,162],[400,26],[400,219],[0,355]],'#9983ae')}
    const s=g.getImageData(0,0,400,400).data,blend={space:'encoded',mode,seed:1};
    if(id===66&&index>0)blend.tone={source:'backdrop',channel:'luminosity',darkStart:index===1?0:.52,darkEnd:index===1?0:.66,lightStart:index===1?.52:1,lightEnd:index===1?.66:1};
    const alpha=id===66?.66:mode==='dissolve'?.53:1;
    for(let i=0;i<s.length;i+=4)if(s[i+3])window.mixTip(data.data,i,s,alpha*s[i+3]/255,blend,i/4%400,Math.floor(i/1600));
    g.putImageData(data,0,0)
   }
   g=old;samples.set(key,c);return c
  };
  const width=n===4?214:286,gap=16,x0=(960-n*width-(n-1)*gap)/2,y=268-width/2;
  for(let i=0;i<n;i++){
   const x=x0+(width+gap)*i,a=.72+i*(3.5/(n-1));
   g.drawImage(get(-1),x,y,width,width);
   if(t>=a)g.drawImage(get(i),x,y,width,width);
   const color=t>=a?ink:muted;
   label(modes[i][1],x+width/2,y+width+55,Math.min(30,(width+2)/modes[i][1].length),color);tap(x+width/2,y+width+64,a);
   if(t>=a)box(x,y+width+82,width,5,blue)
  }
 }else if(id===68){
  const k=q(1.18,1.62),m=q(3.07,3.55);
  flower(248,243,147);fade(k,()=>flower(707,243,147));
  const link=(x,r)=>at(x,247,()=>{const p=new Path2D();p.roundRect(-47,-22,94,44,22);outline(p,ink,9)},1,r);
  if(k>0)fade(k*(1-m),()=>{link(451,-.78);link(509,-.78)});
  if(t>3.55)fade(m,()=>{draw([[437,263],[466,224]],red,7);draw([[494,263],[523,224]],red,7)});
  if(t>=4.5)flower(707,243,147,sea);
  tabs(['同じ画像を参照','参照を解除'],[1.18,3.07]);tap(701,240,4.5)
 }
 else if(id===69){
  const shapeA=x=>[270+169*Math.cos(tau*x)*(1-.13*Math.sin(tau*x)),246+149*Math.sin(tau*x)];
  const a=Array.from({length:121},(_,i)=>shapeA(i/120));
  const jewel=[[570,162],[636,93],[773,93],[859,162],[709,395]];
  poly(a,sea);oval(234,205,49,34,mint);dot(215,193,12,white);poly(jewel,warm);
  poly([jewel[0],jewel[2],jewel[3]],'#fed275');poly([jewel[0],[698,163],jewel[4]],red);
  tabs(['投げ縄','多角形'],[0,2.42]);
  const route=v=>[shapeA(v)[0]*1.06-16,shapeA(v)[1]*1.07-18];
  if(t<1.96)trail(route,.44,1.95,ink,4);else ants(path(a.map((_,i)=>route(i/120)),true));
  actions.unshift([.44,1.95,route]);
  const n=Math.min(6,Math.max(0,Math.floor((t-2.94)/.39)+1));
  const points=[...jewel,jewel[0]];
  if(n>1)ants(path(points.slice(0,n)));
  points.forEach(([x,y],i)=>{tap(x,y,2.94+i*.39);if(i<n)control(x,y)});
 }else if(id===70){
  // Regions are composited with the same binary set operations as hard masks.
  const comb=['source-over','destination-out','destination-in','xor'],names=['追加','削る','共通','重なり除外'];
  for(let i=0;i<4;i++){
   const x=129+234*i,a=.65+i*1.25;
   const c=document.createElement('canvas');c.width=226;c.height=217;
   const h=c.getContext('2d'),p=circ(78,111,71),s=circ(148,111,71);
   h.fillStyle=sea;h.fill(p);h.globalCompositeOperation=comb[i];if(t>a)h.fill(s);
   g.drawImage(c,x-113,165);
   outline(circ(x-35,276,71),ink,3);outline(circ(x+35,276,71),ink,3);
   label(names[i],x,438,30,t>a?ink:muted);
   if(t>a)box(x-70,465,140,5,blue);tap(x,443,a)
  }
 }else if(id===71){
  const j=tabs(['つながった部分だけ','同じ色'],[0,2.66],512);
  const coords=[[217,173],[351,313],[480,173],[617,313],[749,173]];
  for(const [i,[x,y]]of coords.entries()){
   const selected=(t>=1&&t<2.66&&i===0)||(t>=3.56&&!(i%2));
   dot(x,y,91,i%2?sea:red);
   if(selected)ants(circ(x,y,92))
  }
  actions.unshift([1,1.16,coords[0]]);tap(217,173,3.56)
 }else if(id===72){
  const p=new Path2D('M248 384 Q147 319 254 241 Q166 95 331 118 Q410 5 526 116 Q716 57 696 225 Q837 337 657 397 Q474 432 248 384Z');
  shape(p,sky);outline(p,ink,6);
  const points=[[254,241],[254,151],[372,156],[374,351],[521,351],[557,158],[642,170],[658,322],[717,313],[784,311]];
  const run=(ps,v)=>{const k=v*(ps.length-1),i=Math.min(ps.length-2,Math.floor(k));return drag(...ps[i],...ps[i+1])(k-i)};
  const add=v=>run(points,v),erase=v=>[808-73*v,261+115*v];
  const mask=document.createElement('canvas');mask.width=960;mask.height=450;
  const old=g;g=mask.getContext('2d');g.lineCap='round';g.lineJoin='round';
  trail(add,.55,3,blue,95);g.globalCompositeOperation='destination-out';trail(erase,3.97,5.23,blue,104);g=old;
  fade(.52,()=>g.drawImage(mask,0,0));
  const j=tabs(['選択を筆で足す','選択を筆で消す'],[0,3.4]);
  if(t>.5&&t<3||t>3.96&&t<5.23)outline(circ(...(j===0?add(q(.55,3)):erase(q(3.97,5.23))),49),ink,3);
  actions.unshift([.55,3,add]);actions.push([3.97,5.23,erase]);
 }else if(id===73){
  const names=['広げる','縮める','ぼかす','境界だけ'];
  for(let i=0;i<4;i++){
   const x=129+234*i,a=.58+i*1.25,v=q(a,a+.39),r=75+(i===0?25:i===1?-25:0)*v;
   if(i===2&&v>0){
    const grad=g.createRadialGradient(x,265,75-34*v,x,265,75+34*v);
    grad.addColorStop(0,sea);grad.addColorStop(1,'#29999e00');dot(x,265,75+34*v,grad)
   }else dot(x,265,r,sea);
   if(i===3)dot(x,265,56*v,bg);ants(circ(x,265,75),ink,3);
   label(names[i],x,439,30,v?ink:muted);tap(x,447,a)
  }
 }else if(id===74||id===75){
  const j=id===74?tabs(['反転','解除','選び直す'],[1.33,2.9,4.23]):tabs(['名前を付けて保存','解除','保存した範囲を使う'],[.68,1.98,3.55]);
  const r=rect(211,37,538,414),p=circ(480,237,147);
  shape(r,sky);dot(480,237,147,warm);
  for(let i=0;i<8;i++)at(480,237,()=>draw([[0,-173],[0,-191]],warm,10),1,tau*i/8);
  if(j!==1){
   const inv=id===74&&j>=0;
   if(inv){shape(p,'#24274b60');ants(r)}
   else{const mask=new Path2D(r);mask.addPath(p);g.fillStyle='#24274b60';g.fill(mask,'evenodd')}
   ants(p)
  }
  if(id===75&&j===2){const d=drag(264,281,698,180);clip(p,()=>trail(d,4,5.29,red,62));actions.push([4,5.29,d])}
 }else if(id===76){
  const j=tabs(['境界だけ移動','選んだ絵を移動'],[0,3.04]),v=q(.65,1.56)-q(2.2,2.80),z=q(3.68,4.96);
  box(164,72,626,341,sky);flower(321+321*z,248,131);
  ants(rect(190+321*(v+z),112,262,275));
  // Boundary offsets are entered numerically. The artwork stays at its source.
  if(j===0)label(v>.28?'横  +160 px':'横  0 px',480,456,25);
  actions.push([3.68,4.96,a=>[321+321*a,248]])
 }else if(id===78){
  const c=[[247,58],[714,58],[714,429],[247,429]],d=[[247,58],[714,153],[714,347],[247,429]];
  const actual=c.map(([x,y],i)=>[x,lerp(y,d[i][1],i===1?q(1.06,2.08):q(3,4.1))]);
  poly([[75,11],[880,172],[880,331],[75,473]],'#dfd6c9');
  const uv=(x,y)=>[247+467*x,lerp(lerp(58,actual[1][1],x),lerp(429,actual[2][1],x),y)];
  const fig=(a,col)=>poly(a.map(v=>uv(...v)),col);
  poly(actual,ink);fig([[.04,.05],[.96,.05],[.96,.95],[.04,.95]],'#f4e9ca');
  fig(Array.from({length:101},(_,i)=>[.35+.18*Math.cos(i*tau/100),.34+.219*Math.sin(i*tau/100)]),red);
  fig([[.04,.79],[.25,.56],[.74,.95],[.04,.95]],sea);
  fig([[.27,.95],[.71,.33],[.96,.59],[.96,.95]],blue);
  actual.forEach(([x,y])=>control(x,y));label('自由変形・四隅',476,534);
  actions.push([1.06,2.08,v=>[714,58+95*v]],[3,4.1,v=>[714,429-82*v]])
 }else if(id===79){
  const v=q(1.56,3.34),z=q(3.75,4.88);
  const pt=(i,j)=>[197+i*143,117+j*73+(j===2&&i===2?58*v:j===1&&i===2?42*z:0)];
  for(let i=0;i<4;i++)for(let j=0;j<4;j++)
   poly([pt(i,j),pt(i+1,j),pt(i+1,j+1),pt(i,j+1)],(i+j)%2?warm:'#ffedb7');
  for(let i=0;i<=4;i++){
   draw([0,1,2,3,4].map(j=>pt(i,j)),ink,3);draw([0,1,2,3,4].map(j=>pt(j,i)),ink,3);
   for(let j=0;j<=4;j++)control(...pt(i,j))
  }
  if(t>.53)dot(197,117,9,ink);label('網で曲げる',481,514);tap(197,117,.53);
  actions.push([1.56,3.34,v=>[483,263+58*v]],[3.75,4.88,v=>[483,190+42*v]])
 }else if(id===80){
  const v=q(.63,2.35)-q(3.73,5.21)*.77;
  const p=new Path2D('M225 233 Q255 72 546 167 Q680 181 733 88 L700 230 L733 378 Q677 282 547 297 Q247 367 225 233 Z');
  shape(p,sea);clip(p,()=>{for(let x=320;x<566;x+=59)draw([[x,150],[x-16,315]],mint,25)});
  dot(286,216,12,ink);
  // Displace just the dorsal contour, preserving the tail and eye.
  const k=152-90*v;shape('M375 168 Q421 '+(2*k-180)+' 525 169 L525 214 H375Z',sea);
  outline(circ(450,k,79),ink,3);
  tabs(['押す','なぞった場所を戻す'],[0,3.03]);actions.unshift([.63,2.35,a=>[450,152-90*a]]);actions.push([3.73,5.21,a=>[450,62+69*a]])
 }else if(id===81){
  const x=lerp(263,480,q(.69,2.52))+57*q(4.09,4.78);
  box(106,48,748,390,sky);flower(x,242,145);
  if(t>2.21&&t<3.19)draw([[480,21],[480,464]],blue,4);
  const sw=t>3.49&&t<4.88;
  label(sw?'吸着 OFF':t<3.17?'キャンバスの中央':'次の操作だけ吸着を解除',480,517,31,sw?blue:ink);
  actions.push([.69,2.52,a=>[263+217*a,242]],[3.49,3.65,[508,531]],[4.09,4.78,a=>[480+57*a,242]])
 }else if(id===82){
  const a=q(.81,1.4),b=q(3.25,3.88);
  const x=[140,302,453,801],y=[277,143,324,221];
  for(let i=0;i<4;i++){
   const cx=lerp(x[i],140+i*661/3,b),cy=lerp(y[i],277,a);
   flower(cx,cy,80,[sea,red,ink,mint][i])
  }
  if(t>=.81&&t<3)draw([[40,277],[917,277]],blue,3);
  if(t>=3.25){for(let i=0;i<3;i++){let p=230+i*661/3;draw([[p,278],[p+40,278]],blue,4);draw([[p,268],[p,288]],blue,4);draw([[p+40,268],[p+40,288]],blue,4)}}
  tabs(['縦の中心をそろえる','横に等間隔'],[.81,3.25]);
 }else if(id===83){
  const c=document.createElement('canvas');c.width=c.height=12;const h=c.getContext('2d');
  ['000000000000','001000000100','001110011100','001111111100','011111111110','012211112210','012311113210','011111111110','001112211100','000122221000','000011110000','000000000000'].forEach((s,y)=>[...s].forEach((v,x)=>{h.fillStyle=[sky,warm,white,ink][v];h.fillRect(x,y,1,1)}));
  const side=96+288*q(.6,2.35);
  for(const [i,x]of [258,702].entries()){g.imageSmoothingEnabled=!i;g.drawImage(c,x-side/2,243-side/2,side,side)}
  tabs(['なめらか','ドット絵向け'],[0,2.72],516,888)
 }else if(id===84){
  const turn=.46*(q(.6,1.5)-q(2.24,2.55)+q(3.78,4.08));
  at(480,240,()=>{stage(-156,-156,312,scene);outline(rect(-156,-156,312,312),blue,4);for(const i of [-1,1])for(const j of [-1,1])control(156*i,156*j)},1,turn);
  tabs(['直前の調整を戻す','調整をやり直す'],[2.24,3.78]);
  actions.unshift([.6,1.5,v=>[480+234*Math.cos(-.785+.46*v),240+234*Math.sin(-.785+.46*v)]])
 }
 else if(id===85){
  box(209,36,542,422,sky);
  poly([[269,399],[269,170],[481,56],[691,170],[691,399]],'#fee7b7');
  poly([[239,182],[481,41],[721,182]],red);box(285,192,392,18,warm);box(418,348,124,51,sea);
  const j=tabs(['直線','円・楕円'],[0,2.68]);
  for(const [i,y] of [397,425].entries()){
   if(j===0)draw([[227,y],[736,y]],blue,2);
   const a=.45+i*1.08,b=a+.7,f=drag(249,y,708,y);trail(f,a,b,ink,10);actions.push([a,b,f])
  }
  if(j===1)outline(circ(480,275,53),blue,3);
  const f=v=>[480+53*Math.cos(tau*v),275+53*Math.sin(tau*v)];
  trail(f,3.17,5.06,ink,12);actions.push([3.17,5.06,f])
 }else if(id===86){
  const vp=[750,101],front=[[185,232],[487,232],[487,444],[185,444]],back=front.map(([x,y])=>[lerp(x,vp[0],.48),lerp(y,101,.48)]);
  draw([[57,101],[894,101]],'#9cb7d7',2);
  for(const p of front.slice(0,3))draw([vp,p],blue,2);
  control(...vp);label('消失点',750,51,27);shape(path(front,true),warm);outline(path(front,true),ink,7);
  // Horizon at y=101. The right face is visible only for x < vanishing x.
  for(const [i,k] of [0,1,2].entries()){
   const p=front[k],f=drag(...p,...back[k]),a=.34+i*1.04;
   trail(f,a,a+.74,ink,8);actions.push([a,a+.74,f]);
  }
  for(let k=0;k<2;k++){const end=drag(...back[k],...back[k+1]),a=3.42+.82*k;trail(end,a,a+.61,ink,8);actions.push([a,a+.61,end])}
  if(t>4.85)fade(q(4.85,5.3),()=>{for(let k=0;k<2;k++){const p=path([back[k],back[k+1],front[k+1],front[k]],true);shape(p,k===0?'#ffdd86':red);outline(p,ink,8)}});
  label('一点透視',480,534)
 }else if(id===87){
  const center=[480,244],j=tabs(['放射 × 6','万華鏡 × 6'],[0,3]);
  for(let i=0;i<6;i++)at(...center,()=>{draw([[0,0],[0,-218]],line,3)},1,i*tau/6);
  const f=v=>[61*Math.sin(v*Math.PI)+v*35,-28-v*161];
  const h=v=>[30*Math.sin(v*Math.PI)+v*17,-27-v*87];
  for(let i=0;i<6;i++)at(...center,()=>{
   trail(f,.34,2.05,sea,17);
   if(j===1)for(let sign of [-1,1]){g.save();g.scale(sign,1);trail(h,3.45,4.91,red,11);g.restore()}
  },1,i*tau/6);
  const shifted=f=>v=>[480+f(v)[0],244+f(v)[1]];
  dot(...center,21,warm);actions.unshift([.34,2.05,shifted(f)]);actions.push([3.45,4.91,shifted(h)])
 }else if(id===88){
  for(const y of [110,375])draw([[110,y],[850,y]],'#96afe2',3);
  const top=drag(166,110,796,110),bottom=drag(166,375,796,375);
  const wave=v=>[166+630*v,247+53*Math.sin(6*Math.PI*v)];
  trail(top,.21,1.12,ink,14);trail(wave,2.27,3.8,red,15);trail(bottom,4.32,5.39,ink,14);
  actions.push([.21,1.12,top],[1.66,1.88,[480,517]],[2.27,3.8,wave],[4.32,5.39,bottom]);
  label(t<1.32||t>3.8?'直線定規':'次の一筆だけ吸着を解除',480,514,32,t>=1.66&&t<3.81?red:ink)
 }else if(id===91){
  const badge=x=>at(x,258,()=>{dot(0,0,99,ink);poly([[0,-77],[22,-27],[76,-22],[33,14],[47,69],[0,39],[-47,69],[-33,14],[-76,-22],[-22,-27]],warm)});
  badge(210);tabs(['選んだ図形を登録','配置をプレビュー','配置を確定'],[.59,1.82,3.24]);
  if(t>.59&&t<1.82)ants(rect(105,153,210,210),blue);
  if(t>=1.82){fade(t<3.24?.55:1,()=>badge(480));if(t<3.24)ants(rect(375,153,210,210),blue)}
  if(t>=4){fade(t<4.94?.55:1,()=>badge(750));if(t<4.94)ants(rect(645,153,210,210),blue)}
  tap(480,522,4);tap(760,522,4.94)
 }else if(id===92){
  const rough=v=>{const a=v*tau,k=1+.048*Math.sin(5*a)+.039*Math.cos(8*a)+.02*Math.sin(17*a);return [480+206*k*Math.cos(a),238+160*k*Math.sin(a)]};
  const j=tabs(['直前の線を補正','この形を適用','手描き線に戻す'],[2.08,3.33,4.76]);
  if(j===-1||j===2)trail(rough,.22,1.74,ink,14);
  else{const p=new Path2D();p.ellipse(480,238,206,160,0,0,tau);outline(p,ink,14);if(j===0)ants(rect(260,64,440,348),blue,3)}
  actions.unshift([.22,1.74,rough])
 }else if(id===93){
  const x=480,y=211,dh=195*(q(1,2.6)-.73*q(3.15,4.64));
  const p=new Path2D();p.moveTo(119,364);p.bezierCurveTo(186,366,x-192,y+dh,x,y);p.bezierCurveTo(x+192,y-dh,714,373,861,369);
  outline(p,sea,18);draw([[x-192,y+dh],[x+192,y-dh]],blue,4);
  for(const a of [[119,364],[x-192,y+dh],[x,y],[x+192,y-dh],[861,369]])control(...a);
  actions.push([1,2.6,v=>[x-192,y+195*v]],[3.15,4.64,v=>[x+192,y-195+142.35*v]]);
  label('曲線ハンドル',480,527)
 }else if(id===94){
  const k=11+80*q(1.52,3.3)-38*q(3.98,5.15);
  const pts=Array.from({length:121},(_,i)=>i/120);
  const edge=(v,s)=>[107+746*v,257+74*Math.cos(v*tau)+s*(11+(k-11)*(1-Math.abs(v*2-1)))];
  poly([...pts.map(x=>edge(x,1)),...pts.slice().reverse().map(x=>edge(x,-1))],sea);
  control(...edge(0,0));control(...edge(1,0));tap(480,183,.47);
  if(t>.47){draw([[480,183-k],[480,183+k]],blue,4);control(480,183);control(480,183+k)}
  actions.push([1.52,3.3,v=>[480,194+80*v]],[3.98,5.15,v=>[480,274-38*v]]);
  label('この点の線幅',480,523)
 }else if(id===95){
  for(const [i,mode]of ['区間','交点まで','線全体'].entries()){
   const x=177+i*302,begin=.53+i*1.38;
   const a=begin<t,b=begin+.91<t;
   const end=[29,67,129][i];
   outline(circ(x,255,67),sea,16);
   if(i!==2){draw([[x-129,255],[x-end,255]],ink,13);draw([[x+end,255],[x+129,255]],ink,13)}
   if(!b)draw([[x-end,255],[x+end,255]],a?red:ink,13);
   if(i===0&&t<begin+.91){control(x-29,255);control(x+29,255)}
   label(mode,x,419,31,a?ink:muted);tap(x,255,begin)
  }
 }else if(id===96){
  const pts=[[107,348],[261,109],[460,359],[681,139],[852,304]];
  const j=tabs(['点を減らす','曲線をなめらかにする'],[1.54,3.48]);
  const many=[pts[0]];
  for(let i=1;i<pts.length;i++)for(let d=1;d<=6;d++){
   const [x,y]=drag(...pts[i-1],...pts[i])(d/6);many.push([x,y+(d===6?0:Math.cos(d*3.14)*7)])
  }
  const p=new Path2D();p.moveTo(...pts[0]);p.bezierCurveTo(132,308,203,109,...pts[1]);p.bezierCurveTo(336,109,380,359,...pts[2]);p.bezierCurveTo(542,359,619,139,...pts[3]);p.bezierCurveTo(740,139,823,269,...pts[4]);
  outline(j===1?p:path(j===0?pts:many),sea,15);
  for(let v of j===-1?many:pts)control(...v)
 }else throw Error('Unknown layer, selection, transform or guide demonstration '+id);
 actions.sort((a,b)=>a[0]-b[0]);gesture(t,actions,.35);g.restore();
};
})();
