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
 input.min=name==='Gペン'?.75:.01;
 input.dataset.fullSize=preferred;input.max=Math.max(preferred,actual);input.value=actual
}
function softNib(name){return ['柔らかい消しゴム','エアブラシ','やわらかい筆'].includes(name)}
const penCurves=new Map();
const linear5=()=>[[0,0],[.5,.5],[1,1]];
let nibSlot,nibs;
function resetNibs(){penCurves.clear();nibSlot='draw';nibs={draw:['丸ペン',18,100],erase:['硬い消しゴム',128,100]}}
resetNibs();
function switchNib(t){
 if(!['draw','erase'].includes(t)||nibSlot===t)return;
 nibs[nibSlot]=[brush,size,strength];[brush,size,strength]=nibs[t];nibSlot=t
}
function brushBox(){
 const changes=new Map(penCurves);
 let next=brush,diameter=size,power=strength,path=[],pointer,onlyStars=false;
 openBox('筆を選ぶ','<div id="brushView"><div class="shelf5"><div class="row"><input id="brushSearch" class="grow" type="search" placeholder="筆名・用途" aria-label="筆名・用途">'+
 btn('favOnly','★','',false,'お気に入りだけ')+'</div><div id="penList"></div></div>'+
 '<section class="trialPaper"><div class="row"><strong class="grow" id="penName5"></strong>'+btn('star5','☆','',false,'お気に入り')+'</div>'+
 '<canvas id="pad" width="720" height="230" aria-label="筆を試す場所"></canvas><div class="row"><small class="grow">試し線を描いて筆を切り替え</small>'+btn('padReset','見本に戻す')+'</div>'+
 meter('trialSize','太さ',diameter,.01,4096,' px',.01)+meter('trialInk','濃さ',power,0,100)+
 '<details id="pressure5"><summary>筆圧で太さを変える</summary><div class="row"><svg viewBox="0 0 100 100" width="80" height="80" aria-hidden="true"><path d="M0 0V100H100M0 100L100 0"/><path id="curve5"/><circle r="4" id="knot5"/></svg><div class="grow">'+
 meter('in5','筆圧',50,1,99)+meter('out5','太さ',50,0,100)+'</div></div><div class="row"><small class="grow" id="meaning5"></small>'+btn('straight5','直線に戻す')+'</div></details>'+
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
    syncPressure();compare()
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
  const trace={kind:'trial',points:[],ink:pad,testCurve:changes.get(next)||linear5()};ctx.globalAlpha=power*.01*(softNib(next)?.56:1);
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
  brush=next;penCurves.set(next,changes.get(next)||linear5());size=diameter;strength=power;dock();$('penType')?.focus()
 });
 function syncPressure(){
  const [x,y]=(changes.get(next)||linear5())[1];
  $('curve5').setAttribute('d','M0 100L'+x*100+' '+(100-y*100)+'L100 0');
  $('knot5').setAttribute('cx',x*100);$('knot5').setAttribute('cy',100-y*100);
  $('in5').value=x*100;$('out5').value=y*100;
  track($('in5'));track($('out5'));
  $('meaning5').textContent='筆圧'+$('in5').value+'%で指定した太さの'+$('out5').value+'%';
 }
 function pressure(){
  changes.set(next,brushUI.moveCurvePoint(linear5(),1,+$('in5').value/100,+$('out5').value/100));
  syncPressure();compare()
 }
 listen('in5',pressure);listen('out5',pressure);
 click('straight5',()=>{changes.set(next,linear5());syncPressure();compare()});
 syncPressure();rows();compare();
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

// Layer and on-art entry points share the selected layer, not a second selection.
click('open5',commands);
click('mix5',mixSheet);
click('fx5',()=>openRecipe());
const stackCache=new WeakMap();
function mixSheet(){
 if(!ready()||!editable())return;
 const layer5=cur(),w=Math.max(1,Math.round(300*W/Math.max(W,H))),h=Math.max(1,Math.round(300*H/Math.max(W,H)));
 openBox('合成を比較','<div class="split5"><div class="edit5"><input id="blendTerm" type="search" placeholder="合成名を絞り込む" aria-label="合成名を絞り込む"><div id="blendGrid"></div></div>'+
 '<div class="edit5"><strong id="mixTitle"></strong><canvas id="mixPic" aria-label="下の層との合成見本"></canvas>'+
 meter('mixOpacity','濃さ',layer5.opacity,0,100)+
 '<label>計算方法<select id="mixSpace"><option value="encoded">通常の色</option><option value="linear">線形光</option></select></label>'+
 '<small>選んだ層とその下の絵を縮小して比較します。試作のキャンバスに反映できるのは簡易合成5種です。</small>'+
 '<div id="mixNote" role="status"></div><div class="row wrap">'+btn('mixBefore','元の設定','eye',false)+btn('mixApply','簡易合成で反映','check')+'</div></div></div>');
 const target=$('mixPic');target.width=w;target.height=h;
 const c=target.getContext('2d',{willReadFrequently:true});
 for(const l of layers){
  if(l===layer5)break;
  if(!l.show)continue;
  c.globalAlpha=l.opacity*.01;c.globalCompositeOperation=l.mode;c.drawImage(l.canvas,0,0,w,h)
 }
 const under=c.getImageData(0,0,w,h).data,top=scaledPixels(layer5.canvas,w,h);
 const modes={'normal':'source-over',multiply:'multiply',screen:'screen','linear-dodge':'lighter',overlay:'overlay'};
 const initial=Object.keys(modes).find(key=>modes[key]===layer5.mode);
 let current=initial,before=false,timer;
 const grid=$('blendGrid'),note=$('mixNote'),apply=$('mixApply');
 apply.className='primary';
 function draw(){
  const mode=before?initial:current,space=before?'encoded':$('mixSpace').value;
  const alpha=(before?layer5.opacity:+$('mixOpacity').value)/100;
  const frame=new ImageData(under.slice(),w,h),blend={mode,space,seed:1};
  for(let i=0;i<top.length;i+=4){
   if(top[i+3])blendUI.blendArtworkPixel(frame.data,i,top,top[i+3]/255*alpha,blend,(i/4)%w,Math.floor(i/4/w))
  }
  c.putImageData(frame,0,0)
 }
 function update(){
  $('mixTitle').textContent=layer5.name+'　／　'+blendUI.names[before?initial:current];
  for(const b of grid.children)b.setAttribute('aria-pressed',b.dataset.mode===current);
  $('mixBefore').setAttribute('aria-pressed',before);
  const simple=!!modes[current]&&$('mixSpace').value==='encoded';
  apply.disabled=!simple||before;
  note.textContent=before?'元の設定を表示中':!simple?'この設定は見本のみです。':'反映後は見本と透明部分の色に差が出ます。';
  cancelAnimationFrame(timer);timer=requestAnimationFrame(draw)
 }
 for(const [mode,name] of Object.entries(blendUI.names)){
  const b=document.createElement('button');b.textContent=name;b.dataset.mode=mode;b.onclick=()=>{current=mode;before=false;update()};grid.append(b)
 }
 $('blendTerm').oninput=e=>{
  let count=0;
  for(const b of grid.children){b.hidden=!b.textContent.includes(e.target.value.trim());if(!b.hidden)count++}
  grid.dataset.empty=count===0?'true':'false'
 };
 listen('mixOpacity',()=>{before=false;update()});$('mixSpace').onchange=()=>{before=false;update()};
 click('mixBefore',()=>{before=!before;update()});
 apply.onclick=()=>{
  if(cur()!==layer5||apply.disabled)return;
  const opacity=+$('mixOpacity').value;dialog.close();
  act('合成と濃さを変更',()=>replace({mode:modes[current],opacity}))
 };
 dialog.addEventListener('close',()=>cancelAnimationFrame(timer),{once:true});
 update();grid.querySelector('[aria-pressed=true]').scrollIntoView({block:'nearest'})
}

// Reuse the trial's existing R2 effect worker. Only the copy's pixels are persisted.
// Session-only inputs are keyed by the immutable result canvas, so Undo also restores editability.
function openRecipe(retry){
 if(!ready()||!editable()||pendingJob)return;
 const l=cur(),saved=stackCache.get(l.canvas),source=saved?.source||l.canvas;
 const types=['brightness','hue','gaussian','vibrance','posterize','sharpen','temperature','invert','grayscale'];
 const defs=fxAPI.rasterEffects,make=kind=>({step:fxAPI.newEffect(kind),area:selection});
 const copyEntries=entries=>entries.map(e=>({step:structuredClone(e.step),area:e.area}));
 const entries=retry?copyEntries(retry):saved?copyEntries(saved.entries):[make('brightness')];
 let at=0,before=false,serial=0,timer,job={};
 openBox('効果を重ねる','<div class="split5" id="recipe5"><div class="edit5"><strong id="recipeTarget"></strong>'+
 '<small>上から順に適用</small><div id="recipeList"></div><div class="row"><select id="recipeKind" aria-label="追加する効果" class="grow">'+
 types.map(k=>'<option value="'+k+'">'+esc(defs[k].label)+'</option>').join('')+'</select>'+btn('stepAdd','','plus',null,'効果を追加')+'</div>'+
 '<div class="row wrap">'+btn('stepUp','上へ','arrow-up')+btn('stepDown','下へ','arrow-down')+btn('stepRemove','外す')+'</div>'+
 '<small>試作で重ねられるのはこの9種です。ほかの効果は全機能から開けます。</small></div>'+
 '<div class="edit5"><canvas id="stackPreview" aria-label="選択レイヤーの縮小見本"></canvas><div class="row"><span id="stackStatus" class="grow" role="status"></span>'+btn('stackCompare','元の絵','eye',false)+'</div>'+
 '<div id="stackParams"></div><small>効果の再編集は、この画面で結果の層に描き加えるまで。保存されるのは見た目だけです。</small>'+
 btn('stackApply',saved?'編集を反映':'元の層を隠して複製に適用','check')+'</div></div>');
 $('recipeTarget').textContent=l.name;
 const pic=$('stackPreview'),ratio=Math.min(360/W,186/H,1),w=pic.width=Math.max(1,Math.round(W*ratio)),h=pic.height=Math.max(1,Math.round(H*ratio));
 const original=scaledPixels(source,w,h),info=$('stackStatus'),apply=$('stackApply');
 let changedPixels;
 apply.className='primary';
 const enabled=()=>entries.filter(e=>e.step.enabled);
 async function filtered(j,pixels,width,height,full){
  let n=0;
  for(const entry of enabled()){
   j.check?.();const mask=entry.area?scaledPixels(entry.area,width,height,true):null;
   pixels=await runFX(j,pixels,mask,width,height,entry.step);
   if(full)j.progress(++n,enabled().length)
  }
  return pixels
 }
 function stop(){serial++;clearTimeout(timer);job.abort?.()}
 dialog.addEventListener('close',stop,{once:true});
 function showPreview(){
  pic.getContext('2d').putImageData(new ImageData(before||!changedPixels?original:changedPixels,w,h),0,0);
  $('stackCompare').setAttribute('aria-pressed',before);
  apply.disabled=before||!changedPixels||!enabled().length||(!saved&&atLimit())
 }
 function update(){
  stop();const ticket=serial;before=false;changedPixels=null;showPreview();
  info.textContent='見本を更新中…';
  timer=setTimeout(async()=>{
   try{
    const out=await filtered(job,original.slice(),w,h,false);
    if(ticket!==serial||!pic.isConnected)return;
    changedPixels=out;
    info.textContent=!enabled().length?'すべて無効です':!saved&&atLimit()?'複製する空きがありません':enabled().length+'件の効果';
    showPreview()
   }catch(error){if(ticket===serial)info.textContent=error.message}
  },100)
 }
 function layout(focus){
  const list=$('recipeList');list.replaceChildren();
  entries.forEach(({step},i)=>{
   const b=document.createElement('button');b.id='step'+i;
   b.textContent=(i+1)+'　'+defs[step.kind].label+(step.enabled?'':'（無効）');
   b.setAttribute('aria-pressed',at===i);
   b.onclick=()=>{at=i;layout(b.id)};list.append(b)
  });
  const entry=entries[at],{step}=entry;
  $('stepUp').disabled=at===0;$('stepDown').disabled=at===entries.length-1;$('stepRemove').disabled=entries.length===1;
  const fields=$('stackParams');
  fields.innerHTML='<div class="row wrap"><label><input type="checkbox" id="stepActive">有効</label><label><input type="checkbox" id="mask5">選択を固定</label></div>'+
   meter('stepPower','強さ',step.strength,0,100);
  $('stepActive').checked=step.enabled;
  $('stepActive').onchange=e=>{step.enabled=e.target.checked;layout('stepActive')};
  $('mask5').checked=!!entry.area;$('mask5').disabled=!entry.area&&!selection;
  $('mask5').onchange=e=>{entry.area=e.target.checked?selection:null;layout('mask5')};
  if(!entry.area&&!selection)fields.insertAdjacentHTML('beforeend','<small>先に囲むと効果の範囲を固定できます。</small>');
  const params=defs[step.kind].parameters;
  fields.insertAdjacentHTML('beforeend',params.map(({label,min,max,step:inc},i)=>max===1&&min===0&&inc===1?
   '<label><input type="checkbox" id="param'+i+'">'+esc(label)+'</label>':meter('param'+i,esc(label),step.values[i],min,max,'',inc)).join(''));
  listen('stepPower',n=>{step.strength=n;update()});
  params.forEach((param,i)=>{
   const el=$('param'+i);
   if(el.type==='checkbox'){el.checked=!!step.values[i];el.onchange=()=>{step.values[i]=+el.checked;update()}}
   else listen(el.id,n=>{step.values[i]=n;update()})
  });
  if(focus)($(focus)?.disabled?$('step'+at):$(focus))?.focus();
  update()
 }
 function reorder(n){const item=entries.splice(at,1)[0];at+=n;entries.splice(at,0,item);layout('step'+at)}
 click('stepAdd',()=>{entries.push(make($('recipeKind').value));at=entries.length-1;layout('step'+at)});
 click('stepRemove',()=>{entries.splice(at,1);at=Math.min(at,entries.length-1);layout('step'+at)});
 click('stepUp',()=>reorder(-1));click('stepDown',()=>reorder(1));
 click('stackCompare',()=>{before=!before;showPreview()});
 apply.onclick=()=>{
  if(apply.disabled)return;
  const revision=version,mask=selection;
  const match=()=>{if(cur()!==l||revision!==version||selection!==mask||!inStudio()||draft||drag)throw Error('対象が変わったため反映しませんでした')};
  stop();dialog.close();
  task('効果を適用中',async j=>{
   match();const output=await filtered(j,scaledPixels(source,W,H),W,H,true);
   j.check();match();
   const canvas=paper();canvas.getContext('2d').putImageData(new ImageData(output,W,H),0,0);
   stackCache.set(canvas,{entries:copyEntries(entries),source});
   act('効果を重ねる',()=>{
    if(saved)replace({canvas});
    else{
     const next=layer(l.name+'・効果',canvas,l.mode);next.opacity=l.opacity;
     const index=layers.indexOf(l);layers=layers.slice();layers.splice(index,1,{...l,show:false},next);active=next.id
    }
   });
   return saved?'効果を更新しました':'元の層を非表示で残しました'
  },()=>{if(cur()===l)openRecipe(entries);else say('元のレイヤーを選択してください')},true)
 };
 layout()
}
