import {bindPointDrag} from '../ui/pointDrag';
import {editSession} from '../ui/editSession';

import {installWorkspaceDetails} from '../ui/workspaceDetails';
import {validateGradientMap,type GradientMap,type GradientStop} from '@illustro/core';
import {gradientMapIndex,gradientMapTable} from '@illustro/brush-rt';
import {button,labelledField,numberField,paintPreview,selectField} from './tools';
import {gradientToneInspection} from './gradientToneInspection';

export type GradientMapDraft=Readonly<{
  map:GradientMap|null;
  source:ImageData;
  coverage:Uint8Array;
  pixelsAt:(x:number,y:number)=>readonly [number,number];
  /** Original 1:1 document pixels retained only for a small central inspection crop. */
  exact?:Readonly<{
    source:ImageData;coverage:Uint8Array;
    pixelsAt:(x:number,y:number)=>readonly [number,number];
    x:number;y:number;
  }>;
  apply:(map:GradientMap)=>Promise<void>;
}>;
/** Keep a small 1:1 crop from the already-rendered document, without retaining
 * the full 4K RGBA buffer after capture. Pixel coordinates are not rescaled. */
export function extractGradientMapCrop(
  pixels:Uint8Array|Uint8ClampedArray,width:number,height:number,
  coverageAt:(x:number,y:number)=>number,size=128
){
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||
    pixels.length!==width*height*4||!Number.isSafeInteger(size)||size<1||size>256)
    throw Error('原寸プレビューの画像サイズが正しくありません。');
  const w=Math.min(width,size),h=Math.min(height,size);
  const x=Math.floor((width-w)/2),y=Math.floor((height-h)/2);
  const rgba=new Uint8ClampedArray(w*h*4),coverage=new Uint8Array(w*h);
  for(let row=0;row<h;row++)for(let col=0;col<w;col++){
    const px=x+col,py=y+row,to=row*w+col,from=(py*width+px)*4;
    rgba.set(pixels.subarray(from,from+4),to*4);
    const amount=coverageAt(px,py);
    coverage[to]=Math.round(Math.max(0,Math.min(1,Number.isFinite(amount)?amount:0))*255);
  }
  return {x,y,width:w,height:h,rgba,coverage};
}
const defaults:readonly GradientStop[]=[
  {at:0,color:'#232037',opacity:1,midpoint:.5},
  {at:1,color:'#f5ba72',opacity:1,midpoint:.5}
];

export function installGradientMapPanel(host:HTMLElement,api:{
  preview:(image:ImageData|null)=>void;
  capture:(edit:boolean,signal:AbortSignal)=>Promise<GradientMapDraft>;
  storeColors:(colors:readonly string[])=>void;
}){
  const panel=document.createElement('details');panel.className='c06-clipboard-panel';panel.dataset.editPanel='gradient-map';
  const heading=document.createElement('summary');heading.textContent='グラデーションマップ・階調';
  const actions=document.createElement('div');actions.className='c06-clipboard-grid';
  const editor=document.createElement('div');editor.className='gradient-map-editor';editor.hidden=true;
  const showSettings=document.createElement('button');
  showSettings.type='button';showSettings.textContent='調整の設定を開く';showSettings.hidden=true;
  const settings=installWorkspaceDetails('色と階調の設定','effectsBox',showSettings,{
    onVisibility:()=>document.dispatchEvent(new Event('illustro-draft-change'))
  });
  settings.detail.dataset.draftFooter='gradient-map';
  settings.body.append(editor);
  const fields=document.createElement('div');fields.className='c06-clipboard-grid';
  const status=document.createElement('output');status.setAttribute('role','status');
  const levels=numberField(fields,'階調数',256,2,256);
  const dither=document.createElement('input');dither.type='checkbox';
  labelledField(fields,'色の段差を目立ちにくくする',dither);
  const comparisonControls=document.createElement('div');comparisonControls.className='shape-gradient-fields';
  const view=selectField(comparisonControls,'見比べる',[
    ['after','反映後'],['before','反映前'],['split','左が反映前・右が反映後']
  ] as const);
  const stopFields=document.createElement('div');stopFields.className='gradient-map-stop-editor';
  const comparison=document.createElement('canvas');
  comparison.style.maxWidth='100%';comparison.setAttribute('aria-label','作品の加工前後のプレビュー');
  const exactLabel=document.createElement('p');
  exactLabel.hidden=true;
  const exactPreview=document.createElement('canvas');
  exactPreview.hidden=true;
  exactPreview.style.cssText='max-width:100%;width:384px;image-rendering:pixelated';
  exactPreview.setAttribute('aria-label','作品中央の原寸画素での加工前後の比較');
  const mappingLabel=document.createElement('p');mappingLabel.textContent='上が元の明るさ、下が置き換わる色';
  const mapping=document.createElement('canvas');
  mapping.style.maxWidth='100%';mapping.setAttribute('aria-label',mappingLabel.textContent);
  const tone=document.createElement('input');tone.type='range';tone.min='0';tone.max='255';tone.step='1';tone.value='128';
  labelledField(fields,'元の明るさを1段階ずつ確認',tone);
  const toneInfo=document.createElement('output');toneInfo.setAttribute('role','status');
  const toneSwatch=document.createElement('canvas');toneSwatch.width=64;toneSwatch.height=64;
  toneSwatch.style.cssText='width:64px;height:64px;border:1px solid currentColor';
  toneSwatch.setAttribute('aria-label','選んだ明るさに対応する出力色の拡大表示');
  let draft:GradientMapDraft|null=null,sequence=0;
  let stops=[...defaults];
  let startStops=[...stops];

  function data(){
    return validateGradientMap({stops,levels:levels.valueAsNumber,dither:dither.checked});
  }

  function refreshTone(){
    if(!draft)return;
    const map=data();
    const detail=gradientToneInspection(map,tone.valueAsNumber);
    const [r,g,b,a]=detail.rgba;
    const ctx=toneSwatch.getContext('2d');
    if(ctx){
      ctx.clearRect(0,0,64,64);
      ctx.fillStyle='rgba('+[r,g,b,a!/255].join(',')+')';
      ctx.fillRect(0,0,64,64);
    }
    toneInfo.textContent='入力 '+detail.tone+'/255 → 出力 RGB ('+[r,g,b].join(',')+
      ')・透明度 '+a+'/255。隣の明るさとの差は前 '+detail.previousDifference+
      '、後 '+detail.nextDifference+'。全256段階で色が変わる境目は '+detail.transitions+'か所です。'+
      (map.dither?'実際の作品では位置による色の散らし方も反映されます。':'');
  }
  // The source, coverage and dither coordinates stay fixed when a stop
  // moves. Only levels/dither changes require a new lookup index.
  const indices=new WeakMap<ImageData,{levels:number;dither:boolean;values:Uint8Array}>();
  function toneIndices(sample:Pick<GradientMapDraft,'source'|'pixelsAt'>,map:GradientMap){
    const {source,pixelsAt}=sample,prior=indices.get(source);
    if(prior&&prior.levels===map.levels&&prior.dither===map.dither)return prior.values;
    const {width,height,data}=source,values=new Uint8Array(width*height);
    for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i++){
      const o=i*4;
      const light=(.2126*data[o]!+.7152*data[o+1]!+.0722*data[o+2]!)/255;
      const [px,py]=pixelsAt(x,y);
      values[i]=gradientMapIndex(map,light,px,py);
    }
    indices.set(source,{levels:map.levels,dither:map.dither,values});
    return values;
  }
  function refresh(){
    if(!draft)return;
    try{
      const map=data(),table=gradientMapTable(map);
      const paintMapped=(target:HTMLCanvasElement,sample:Pick<GradientMapDraft,'source'|'coverage'|'pixelsAt'>)=>{
        const {source,coverage}=sample,{width,height}=source;
        const index=toneIndices(sample,map);
        const pixels=new Uint8ClampedArray(source.data);
        if(view.value!=='before')for(let y=0;y<height;y++)for(let x=view.value==='split'?Math.floor(width/2):0;x<width;x++){
          const i=y*width+x,o=i*4;
          if(!pixels[o+3]||!coverage[i])continue;
          const k=index[i]!*4,amount=(coverage[i]!/255)*table[k+3]!/255;
          for(let c=0;c<3;c++)pixels[o+c]=Math.round(pixels[o+c]!+(table[k+c]!-pixels[o+c]!)*amount);
        }
        paintPreview(target,pixels,width,height);
        if(target===comparison)api.preview(new ImageData(pixels,width,height));
      };
      paintMapped(comparison,draft);
      if(draft.exact){
        paintMapped(exactPreview,draft.exact);
        exactLabel.textContent='作品中央の原寸 '+draft.exact.source.width+'×'+draft.exact.source.height+
          ' 画素（左上 '+draft.exact.x+', '+draft.exact.y+'）。拡大して色の段差を確認できます。';
        exactLabel.hidden=false;exactPreview.hidden=false;
      }else{exactLabel.hidden=true;exactPreview.hidden=true;}
      const band=new Uint8ClampedArray(256*28*4);
      for(let y=0;y<28;y++)for(let x=0;x<256;x++){
        const offset=(y*256+x)*4;
        if(y<14){band.set([x,x,x,255],offset);continue;}
        const index=gradientMapIndex(map,x/255,x,y-14)*4;
        band.set(table.subarray(index,index+4),offset);
      }
      paintPreview(mapping,band,256,28);
      refreshTone();status.textContent='';
    }catch(error){status.textContent=error instanceof Error?error.message:String(error);}
  }

  let selectedStop=0;
  const track=document.createElement('div');track.className='gradient-map-track';track.append(mapping);
  const labels=document.createElement('div');labels.className='tone-labels';
  labels.innerHTML='<span>暗部</span><span>中間部</span><span>明部</span>';
  const session=editSession(panel,async()=>{
    const current=draft;if(!current)return;
    await current.apply(data());
    if(draft===current){close();status.textContent='色の調整を作品に反映しました。';}
  },status,()=>close(),()=>'階調配色',()=>{panel.open=true;settings.show(true);});
  let frame=0,loading:AbortController|undefined;
  const initial=button('この設定で追加',()=>{session.mark();return session.finish();},status);
  initial.hidden=true;settings.detail.append(initial);
  const preview=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;refresh();});};
  const mark=()=>{initial.hidden=true;session.mark();};
  const changed=()=>{mark();preview();};
  const positionAt=(event:PointerEvent)=>{
    const rect=track.getBoundingClientRect();
    return Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));
  };
  bindPointDrag(track,e=>{
    if(!draft)return;
    const owner=draft,live=stops,previous=selectedStop;
    const index=(e.target as HTMLElement).closest<HTMLElement>('[data-stop]')?.dataset.stop;
    if(index===undefined){
      if(stops.length>=64)return;
      const at=positionAt(e),ctx=mapping.getContext('2d')!;
      const rgb=ctx.getImageData(Math.round(at*255),20,1,1).data;
      const color='#'+Array.from(rgb.slice(0,3),v=>v.toString(16).padStart(2,'0')).join('');
      selectedStop=stops.length;stops.push({at,color,opacity:1,midpoint:.5});startStops.push(stops.at(-1)!);preview();
    }else selectedStop=Number(index);
    const grabbed=selectedStop,original=stops[grabbed]!;
    const owns=()=>draft===owner&&live===stops&&grabbed===selectedStop;
    renderStops();
    return {
      move(event){
        if(!owns())return;
        const at=positionAt(event);
        stops[grabbed]={...original,at};
        track.querySelector<HTMLElement>('[aria-pressed=true]')!.style.left=at*100+'%';preview();
      },
      finish(cancelled){
        if(!owns())return;
        if(cancelled){
          if(index===undefined){stops.splice(grabbed,1);startStops.splice(grabbed,1);}
          else stops[grabbed]=original;
          selectedStop=previous;preview();
        }else if(index===undefined||stops[grabbed]!.at!==original.at)mark();
        renderStops();
      }
    };
  });
  const presets=document.createElement('div');presets.className='map-presets';
  const ramps={
    白黒:'000000 ffffff',反転:'ffffff 000000',セピア:'211713 926445 ffefd2',青灰:'111b2b 627e93 dce7f1',
    朝焼け:'20183c 754978 ff9680 fff3b5',夕焼け:'26152f 9b3643 f57636 ffe59a',
    琥珀:'211510 75421d e59834 fff5c2',暖炉:'120f1b 611923 da5420 ffd79a',
    月夜:'070d20 1c3159 5681a8 f3f4d2',深海:'040924 063368 018a99 d7fff4',
    冬空:'15233e 6c8ec8 c5e1fd fffaf8',青い影:'0a1050 304aa3 9bacd2 fff5e2',
    紫霞:'251538 75459b d2a4ca fff3dc',夢色:'513c77 c68cca ffc7d6 fffada',
    オーロラ:'080c28 342069 118d82 7fffe2 ffffd8',星明かり:'08071d 231956 6973b0 fff3ad',
    青橙:'08202d 146171 c88351 fff0c0',退色フィルム:'303239 7d7171 cba186 ffe9c0',
    重厚:'050c15 222d36 7e634f e5c794',低彩度:'25252c 777779 c2bcb4 f4f0e7',
    柔らかな肌:'552f44 b56e6c f6b8a0 fff2df',暖かな肌:'471c25 a64e36 f19765 ffe4b6',
    透明感:'392e5e a282ae edc8c9 fffbee',血色:'531427 b13149 f5847f ffe0bf',
    夕暮れ:'232037 b55352 fff0ac',寒色:'142241 5484af f1fbff'
  };
  for(const [label,hex] of Object.entries(ramps)){
    const colors=hex.split(' ').map(v=>'#'+v);
    const item=button(label,()=>{
      stops=colors.map((color,i)=>({color,at:i/(colors.length-1),midpoint:.5,opacity:1}));startStops=[...stops];
      for(const child of presets.children)child.ariaPressed=String(child===item);
      selectedStop=0;renderStops();changed();
    },status);
    const strip=document.createElement('span');strip.style.background='linear-gradient(90deg,'+colors.join(',')+')';
    item.prepend(strip);presets.append(item);
  }

  function renderStops(){
    selectedStop=Math.min(selectedStop,stops.length-1);
    const stop=stops[selectedStop]!;
    track.replaceChildren(mapping,...stops.map((s,i)=>{
      const pin=document.createElement('button');pin.type='button';pin.dataset.stop=String(i);
      pin.ariaPressed=String(i===selectedStop);pin.ariaLabel='明るさ '+Math.round(s.at*100)+'% '+s.color;
      pin.style.left=s.at*100+'%';pin.style.background=s.color;
      pin.onclick=event=>{if(!event.detail){selectedStop=i;renderStops();}};
      return pin;
    }));
    const markers=document.createElement('div');markers.className='gradient-map-stops';
    const controls=document.createElement('div');controls.className='shape-gradient-fields';
    markers.setAttribute('role','group');markers.setAttribute('aria-label','編集する色を選ぶ');
    const createMarker=(index:number)=>{
      const marker=document.createElement('button');
      marker.type='button';marker.setAttribute('aria-pressed',String(index===selectedStop));
      function update(){
        const value=stops[index]!;
        marker.textContent=Math.round(value.at*1000)/10+'%';
        marker.style.setProperty('--stop-color',value.color);
        marker.setAttribute('aria-label','明るさ '+marker.textContent+' の色 '+value.color);
      }
      update();
      marker.onclick=()=>{
        selectedStop=index;renderStops();
        stopFields.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true});
      };
      return {marker,update};
    };
    const buttons=stops.map((_,index)=>createMarker(index));
    markers.append(...buttons.map(item=>item.marker));
    const color=document.createElement('input');color.type='color';color.value=stop.color;
    labelledField(controls,'出力色',color);
    const position=numberField(controls,'明るさ（%）',stop.at*100,0,100,.1);
    const midpoint=numberField(controls,'次の色までの中間（%）',stop.midpoint*100,1,99,.1);
    const opacity=numberField(controls,'置き換える強さ（%）',stop.opacity*100,0,100,.1);
    const baseline=startStops[selectedStop];
    const resetPoint=button('この点を開始時に戻す',()=>{
      if(!baseline)return;
      stops[selectedStop]=baseline;renderStops();changed();
    },status);
    const atStart=()=>!baseline||JSON.stringify(stops[selectedStop])===JSON.stringify(baseline);
    resetPoint.hidden=atStart();controls.append(resetPoint);
    controls.oninput=controls.onchange=()=>{
      stops[selectedStop]={at:position.valueAsNumber/100,color:color.value,midpoint:midpoint.valueAsNumber/100,opacity:opacity.valueAsNumber/100};
      resetPoint.hidden=atStart();buttons[selectedStop]?.update();
      const pin=track.querySelector<HTMLElement>('[aria-pressed=true]')!;
      pin.style.left=position.value+'%';pin.style.background=color.value;changed();
    };
    if(stops.length>2)controls.append(button('この色を外す',()=>{
      stops.splice(selectedStop,1);startStops.splice(selectedStop,1);renderStops();changed();
    },status));
    if(stops.length<64)controls.append(button('色を追加',()=>{
      stops.push({at:.5,color:'#a46870',opacity:1,midpoint:.5});startStops.push(stops.at(-1)!);
      selectedStop=stops.length-1;renderStops();changed();
    },status));
    stopFields.replaceChildren(markers,controls);
  }
  levels.oninput=dither.onchange=changed;
  view.onchange=refresh;
  tone.oninput=()=>{try{refreshTone();}catch(error){status.textContent=String(error);}};

  async function start(edit:boolean){
    if(session.dirty()){panel.open=true;settings.show(true);return;}
    panel.open=true;
    const id=++sequence;
    panel.append(status);status.textContent='元の絵を読み込んでいます。';
    draft=null;exactLabel.hidden=true;exactPreview.hidden=true;
    editor.hidden=false;showSettings.hidden=false;settings.show(true);
    editor.inert=true;editor.ariaBusy='true';results.hidden=true;
    editor.before(status);
    selectedStop=0;stops=[...defaults];startStops=[...stops];renderStops();
    mapping.getContext('2d')?.clearRect(0,0,mapping.width,mapping.height);
    loading?.abort();
    const controller=loading=new AbortController();
    await new Promise<void>(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
    if(id!==sequence)return;
    const next=await api.capture(edit,controller.signal).catch(error=>{
      if(id===sequence&&!controller.signal.aborted){close();throw error;}
      return null;
    });
    if(!next)return;
    if(id!==sequence)return;
    loading=undefined;editor.inert=false;editor.ariaBusy='false';results.hidden=false;
    draft=next;
    selectedStop=0;stops=[...(next.map?.stops??defaults)];startStops=[...stops];levels.value=String(next.map?.levels??256);
    dither.checked=next.map?.dither??false;view.value='after';
    renderStops();editor.hidden=false;initial.hidden=edit;showSettings.hidden=false;editor.append(status);settings.show(true);refresh();
  }
  const close=()=>{
    loading?.abort();loading=undefined;cancelAnimationFrame(frame);frame=0;
    initial.hidden=true;session.cancel();api.preview(null);sequence++;draft=null;editor.hidden=true;showSettings.hidden=true;settings.show(false);exactLabel.hidden=true;exactPreview.hidden=true;
    panel.append(status);
  };
  actions.append(
    button('調整レイヤーを作る',()=>start(false),status),
    button('選んだ調整レイヤーを編集',()=>start(true),status)
  );
  const paletteAction=button('停止点の色をパレットへ追加',()=>{
      api.storeColors(data().stops.map(stop=>stop.color));
      status.textContent='停止点の色をパレットへ追加しました。';
    },status);

  panel.addEventListener('toggle',()=>{if(!panel.open&&!session.dirty()&&draft)close();});
  const pane=settings.body.parentElement!;
  new MutationObserver(()=>{
    if(pane.hidden&&loading){close();return;}
    if(pane.hidden&&draft&&!editor.hidden){
      if(!session.dirty())close();
    }
  }).observe(pane,{attributes:true,attributeFilter:['hidden']});
  const diagnostics=document.createElement('details'),diagnosticsTitle=document.createElement('summary');
  diagnosticsTitle.textContent='階調・色の詳しい確認';
  diagnostics.append(diagnosticsTitle,fields,toneSwatch,toneInfo,exactLabel,exactPreview);
  const results=document.createElement('section');results.className='gradient-map-comparison';
  const resultsTitle=document.createElement('h4');resultsTitle.textContent='作品の仕上がり';
  results.append(resultsTitle,comparisonControls,comparison);
  editor.append(labels,track,presets,stopFields,results,diagnostics,paletteAction);
  panel.append(heading,actions,showSettings,status);host.append(panel);
  return {show:(edit:boolean)=>{void start(edit).catch(error=>{status.textContent=String(error);});}};
}
