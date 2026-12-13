'use strict';
// All entry points update the same color, including eyedropper, gradient stops and recent ink.
$('orbitHere').innerHTML=orbitUI.html;
let colorBefore, movingWheel=false, memory5=[];
const orbit5=orbitUI.installOrbitPicker($('colorOrbitPicker'),{
 getHue:()=>hsv[0],getSv:()=>({s:hsv[1],v:hsv[2]}),
 begin(){colorBefore={prev,color,hsv:[...hsv]};movingWheel=true;prev=color},
 onPreview(h,s,v){hsv=[h,s,v];setColor(rgb(),false,false)},
 commit(){movingWheel=false;remember5()},
 cancel(){hsv=colorBefore.hsv;prev=colorBefore.prev;setColor(colorBefore.color,false,false);movingWheel=false}
});
function remember5(){
 if(memory5[0]===color)return;
 memory5=[color,...memory5.filter(s=>s!==color)].slice(0,24);
 const recent=$('recentColors');recent.replaceChildren();
 for(const c of memory5.slice(0,6)){
  const button=document.createElement('button');
  button.style.background=c;button.setAttribute('aria-label','履歴 '+c);
  button.onclick=()=>{setColor(c);recent.firstChild.focus()};
  recent.append(button)
 }
}
function reflectOrbit(){
 orbit5.reflect(...hsv);
 const space=$('space5').value;
 const names={HSV:['色相','彩度','明るさ'],RGB:['赤','緑','青'],HSL:['色相','彩度','明度']}[space];
 const model=orbitUI.fromHex(color),hsl=orbitUI.rgbToHsl(model);
 const values=space==='HSV'?[hsv[0],hsv[1]*100,hsv[2]*100]:space==='RGB'?
  [model.r*255,model.g*255,model.b*255]:[hsl.s?hsl.h:hsv[0],hsl.s*100,hsl.l*100];
 values.forEach((v,i)=>{
  const input=$('ch'+i);
  input.value=space==='RGB'?Math.round(v):+v.toFixed(1);
  input.step=space==='RGB'?1:.1;input.max=space==='RGB'?255:i===0?360:100;
  input.setAttribute('aria-label',space+' '+names[i]);input.title=names[i];
  input.parentNode.firstChild.textContent=space[i]
 });
 if(!movingWheel)remember5()
}
for(let i=0;i<3;i++){
 $('channels').insertAdjacentHTML('beforeend','<label><span></span><input type="number" id="ch'+i+'" min="0" required></label>');
 $('ch'+i).onchange=e=>{
  if(!e.target.checkValidity()){say('0〜'+e.target.max+' の数値を入力してください');reflectOrbit();return}
  const values=[0,1,2].map(j=>+$('ch'+j).value),[h,s,v]=values;
  prev=color;
  if($('space5').value==='RGB')setColor(orbitUI.hex({r:h/255,g:s/255,b:v/255}));
  else if($('space5').value==='HSL'){hsv[0]=h%360;setColor(orbitUI.hex(orbitUI.hslToRgb(h,s/100,v/100)))}
  else {hsv=[h%360,s/100,v/100];setColor(rgb(),false,false)}
 };
 $('ch'+i).onkeydown=e=>{if(e.key==='Enter')e.target.blur()}
}
$('space5').onchange=reflectOrbit;
click('memory',()=>{
 openBox('この画面で使った色','<div id="memoryGrid"></div>');
 for(const c of memory5){
  const b=document.createElement('button');b.textContent=c.toUpperCase();b.style.setProperty('--chip',c);
  b.onclick=()=>{dialog.close();setColor(c)};$('memoryGrid').append(b)
 }
});
click('all5',commands);

// The 11 choices and starter sizes come from foundation.mjs + brushStarterPresets.ts.
// Paint remains the Stage 3 sketch path. No duplicate brush engine or file format.
const penChoices=[
 ['Gペン',16,100,'線画'],['丸ペン',4,100,'線画'],['ミリペン / 製図ペン',4,100,'線画'],
 ['マーカー',128,45,'塗り'],['鉛筆',4,100,'下描き'],['硬い消しゴム',128,100,'消す'],
 ['柔らかい消しゴム',128,100,'消す'],['細線ペン',1.5,100,'線画'],['柔らかい鉛筆',12,100,'下描き'],
 ['濃い塗りマーカー',72,90,'塗り'],['エアブラシ',96,100,'塗り']
];
function scaleDiameter(input,name,actual){
 const preferred=[30,60,60,500,120,1000,1000,24,160,500,1400][penChoices.findIndex(p=>p[0]===name)]||160;
 input.dataset.fullSize=preferred;input.max=Math.max(preferred,actual);input.value=actual
}
function softNib(name){return ['柔らかい消しゴム','エアブラシ','やわらかい筆'].includes(name)}
let nibSlot,nibs;
function resetNibs(){nibSlot='draw';nibs={draw:['丸ペン',18,100],erase:['硬い消しゴム',128,100]}}
resetNibs();
function switchNib(t){
 if(!['draw','erase'].includes(t)||nibSlot===t)return;
 nibs[nibSlot]=[brush,size,strength];[brush,size,strength]=nibs[t];nibSlot=t
}
function brushBox(){
 let next=brush,diameter=size,power=strength,path=[],pointer,onlyStars=false;
 openBox('筆を選ぶ','<div id="brushView"><div class="shelf5"><div class="row"><input id="brushSearch" class="grow" type="search" placeholder="筆名・用途" aria-label="筆名・用途">'+
 btn('favOnly','★','',false,'お気に入りだけ')+'</div><div id="penList"></div></div>'+
 '<section class="trialPaper"><div class="row"><strong class="grow" id="penName5"></strong>'+btn('star5','☆','',false,'お気に入り')+'</div>'+
 '<canvas id="pad" width="720" height="230" aria-label="筆を試す場所"></canvas><div class="row"><small class="grow">試し線を描いて筆を切り替え</small>'+btn('padReset','見本に戻す')+'</div>'+
 meter('trialSize','太さ',diameter,.01,4096,' px',.01)+meter('trialInk','濃さ',power,0,100)+
 '<details><summary>筆先・補正・入力の設定範囲</summary><div id="advancedPen"></div></details>'+
 '<small>筆跡は簡易見本です。紙目や筆圧の再現は本体で確認します。</small>'+
 '<div class="row wrap">'+btn('savePreset','登録した筆','list')+btn('done','この筆で描く','check')+'</div></section></div>');
 $('done').className='primary grow';
 const pad=$('pad'),ctx=pad.getContext('2d');
 const stars=new Set(prefs.stars5||[]);
 function rows(){
  const q=$('brushSearch').value.trim().normalize('NFKC').toLowerCase();
  const list=$('penList');list.replaceChildren();
  for(const [i,[name,px,,group]] of penChoices.entries()){
   if(onlyStars&&!stars.has(name)||!(name+' '+group).toLowerCase().includes(q))continue;
   const b=document.createElement('button');b.id='pen'+i;
   b.innerHTML='<span class="grow">'+(stars.has(name)?'★ ':'')+name+'</span><small>'+group+'</small>';
   b.setAttribute('aria-pressed',name===next);
   b.onclick=()=>{
    [next,diameter,power]=penChoices[i];
    for(const [id,value] of [['trialSize',diameter],['trialInk',power]]){if(id==='trialSize')scaleDiameter($(id),next,value);$(id).value=value;track($(id))}
    for(const el of list.children)el.setAttribute('aria-pressed',el===b);
    compare()
   };list.append(b)
  }
  if(!list.children.length)list.textContent='該当なし。検索語か星の条件を外してください。'
 }
 function compare(){
  const erase=next.includes('消しゴム');
  $('penName5').textContent=next;
  $('star5').textContent=stars.has(next)?'★':'☆';$('star5').setAttribute('aria-pressed',stars.has(next));
  $('done').textContent=erase?'この筆で消す':'この筆で描く';
  ctx.clearRect(0,0,pad.width,pad.height);ctx.save();
  if(erase||hsv[2]>.88&&hsv[1]<.25){ctx.fillStyle='#4B5975';ctx.fillRect(0,0,720,230)}
  if(erase)ctx.globalCompositeOperation='destination-out';
  const points=path.length?path:Array.from({length:112},(_,i)=>({x:83+5*i,y:116+56*Math.sin(i*.064+1.7),p:.35+.65*Math.sin(Math.PI*i/112)}));
  const trace={kind:'trial',points:[],ink:pad};ctx.globalAlpha=power*.01*(softNib(next)?.56:1);
  for(const point of points){trace.points.push(point);paint(trace,point,next,diameter)}
  ctx.restore()
 }
 function follow(e){path.push({...localPoint(pad,e),p:e.pointerType==='pen'&&e.pressure?e.pressure:1});compare()}
 pad.onpointerdown=e=>{if(pointer!=null)return;pointer=e.pointerId;pad.setPointerCapture(pointer);path=[];follow(e)};
 pad.onpointermove=e=>{if(e.pointerId===pointer)follow(e)};
 pad.onlostpointercapture=()=>pointer=null;
 $('brushSearch').oninput=rows;
 click('favOnly',()=>{onlyStars=!onlyStars;$('favOnly').setAttribute('aria-pressed',onlyStars);rows()});
 click('star5',()=>{if(stars.has(next))stars.delete(next);else stars.add(next);prefs.stars5=[...stars];preferences();rows();compare()});
 click('padReset',()=>{path=[];compare()});
 click('savePreset',penShelf);
 scaleDiameter($('trialSize'),next,diameter);
 listen('trialSize',v=>{diameter=v;compare()});listen('trialInk',v=>{power=v;compare()});
 click('done',()=>{
  if(!ready())return;
  dialog.close();choose(next.includes('消しゴム')?'erase':'draw');
  brush=next;size=diameter;strength=power;dock();$('penType')?.focus()
 });
 rows();compare();
 showSettings('advancedPen',entry=>entry[4]==='GAP-002')
}

function showSettings(id,filter){
 const data=settings5.filter(filter);
 if(!data.length)return;
 const list=document.createElement('dl');list.className='settings5';
 list.tabIndex=0;list.setAttribute('aria-label','本体での操作と設定');
 for(const [,route,label,value] of data){
  const title=document.createElement('dt'),text=document.createElement('dd');
  title.textContent=label;text.textContent=route+'　'+value;list.append(title,text)
 }
 $(id).append('本体の設計値',list)
}
const extraTerms5=new Map();
for(const [id,route,label] of settings5)extraTerms5.set(id,(extraTerms5.get(id)||'')+' '+route+' '+label);
