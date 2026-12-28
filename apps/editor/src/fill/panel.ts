import {liveText} from '../ui/liveText';
import {boundaryPixels,type Boundary} from './sourceBlocks';
import {explainAccess} from '../ui/accessReasons';
import {combineSelection,type CombineMode as AreaCombine} from '../selection/mask';
import {toolDetails} from '../ui/toolDetails';
import {expandMask,packMask} from './coverage';
import {paintRuns,type Delta,type TileReader} from './paintRuns';
import {interpretFill as classifyFill,type FillIntent as BaseIntent} from '../interaction/route';
import {appPrompt} from '../ui/appDialogs';
import {toolConfirmation} from '../ui/toolConfirmation';
import type {ColorHint,LayerId,LineRegions,RevisionId} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import type {MaskData} from '../selection/mask';
import type {Point} from '../transform/geometry';
import {NoFillRegion,cropGapNeighborhood,intersectFillMasks,previewNeedsTarget} from './pixels';
import type {FillSettings,GapCandidate,RegionGraph,Walls} from './pixels';
import {releaseLiveFillPreview,runFill,type LiveBoundary} from './run';
import {visibleFillReferenceIds} from './reference';
import {colorHintCenter,moveColorHint} from './colorHintPlacement';
import {isManualBoundaryNoop} from './manualChangeEffect';
import {tryIncrementalBoundaryAddition,tryIncrementalBoundaryRemoval} from './incrementalBoundary';
import {sampleFillDetail} from './detailPreview';
import {LiveRegionTrace,renderLiveRegionPreview} from './liveRegionPreview';

export type Reference=LineRegions['reference'];
export type Destination='active'|'new'|'under'|'color-layer';
export const fillLayerName=(destination:Destination,color:string)=>destination==='color-layer'?'彩色 '+color.toUpperCase():destination==='under'?'塗りつぶしの下地':'塗りつぶし';
export type FillCapture=Readonly<{
  name:string;targetName:string;key:string;width:number;height:number;source:Boundary;target:Uint8Array|null;
  revision:RevisionId;sourceIds:readonly LayerId[];reference:Reference;
  selection:MaskData|null;targetMask:MaskData|null;alphaLocked:boolean;valid:()=>boolean;canAdjust:()=>boolean;referenceValid:()=>boolean;
  patchable:boolean;ink?:Uint8Array;targetTiles?:TileReader;
  apply:(pixels:Uint8ClampedArray|null,color:string,hints?:{id:LayerId;recipe:LineRegions},patch?:Delta,lines?:Boundary,opaque?:Uint32Array)=>Promise<void>;select:(mask:MaskData)=>void;
}>;
type FillIntent=BaseIntent|'lasso';
const interpretFill=(points:readonly Point[],intent:FillIntent,zoom=1)=>classifyFill(points,intent==='lasso'?'loop':intent,zoom);
type Candidate={captured?:FillSettings;intent?:FillIntent;zoom?:number;source:FillCapture;points:readonly Point[];asSelection:boolean;excluded:number[];included:number[];adjustment?:boolean;savedGraph?:RegionGraph;workingGraph?:RegionGraph;workingGraphKey?:string;manual?:Walls;hints?:readonly ColorHint[]};
type Entry={id:LayerId;name:string;data:LineRegions};

export function installFillPanel(host:HTMLElement,api:{
  selection:()=>MaskData|null;imageKind:()=>string|undefined;extractInk:()=>Promise<void>;
  onContextChanged?:()=>void;
  drawing:()=>BrushSurface|null;color:()=>string;documentId:()=>string;targetId:()=>string;targetName:()=>string;
  selectTargetForQueuedFill:(id:string)=>void;
  references:()=>readonly {id:string;name:string;vector:boolean;visible:boolean}[];
  regionLayers:()=>readonly Entry[];
  saveRegion:(regions:LineRegions,id?:LayerId)=>Promise<LayerId>;
  capture:(reference:Reference,destination:Destination,layerIds:readonly string[],needTarget:boolean,stored?:LineRegions,previewOnly?:boolean,regionMode?:boolean)=>Promise<FillCapture>;
}){
  const panel=document.createElement('details');panel.className='c06-clipboard-panel';panel.dataset.toolPanel='smartFill';
  const summary=document.createElement('summary');summary.textContent='塗りつぶし・線画の領域';
  const options=document.createElement('div');options.className='c06-clipboard-grid';
  const actions=document.createElement('div');actions.className='c06-clipboard-grid';
  const output=document.createElement('output');output.setAttribute('role','status');
  const targets=document.createElement('output');targets.className='fill-targets';
  let intent:FillIntent='auto';
  let painted:{source:FillCapture;mask:()=>MaskData;repeat?:{key:string;runs:Uint32Array}}|null=null;
  let context={reference:'',destination:'',pending:false};
  const analysisState=document.createElement('output');analysisState.setAttribute('role','status');
  const preview=document.createElement('canvas');preview.hidden=true;preview.style.cssText='max-width:100%;border:1px solid currentColor;image-rendering:auto';
  preview.setAttribute('aria-label','塗り候補と線画領域のプレビュー');
  const detailPreview=document.createElement('canvas');
  detailPreview.hidden=true;detailPreview.width=64;detailPreview.height=64;
  detailPreview.style.cssText='width:192px;max-width:100%;height:auto;aspect-ratio:1;border:1px solid currentColor;image-rendering:pixelated';
  detailPreview.setAttribute('aria-label','タップした位置の元の画素を一つずつ拡大表示');
  const gapZoom=document.createElement('canvas');
  gapZoom.hidden=true;gapZoom.width=144;gapZoom.height=144;gapZoom.style.cssText='max-width:100%;border:1px solid currentColor';
  gapZoom.setAttribute('aria-label','隙間候補の拡大表示');
  let gesture:BrushSurface|null=null,gestureEpoch=0,running=false,currentGraph:RegionGraph|null=null,previous:RegionGraph|null=null;
  let endLiveGesture:(()=>void)|null=null;
  let capture:FillCapture|null=null,previousCapture:FillCapture|null=null,graphTolerance=0,graphGap=0,confirmed=false;
  let saved:Entry|undefined,candidate:Candidate|null=null,lastFill:Candidate|null=null,excludedGap=-1,inspectedRegion=0;
  let pending:(Awaited<ReturnType<typeof runFill>>&{patch?:Delta;opaque?:Uint32Array;repeatKey?:string})|null=null;
  let displayDocument='';
  let candidateGeneration=0,pendingColor='#000000';
  let previewAbort:AbortController|null=null,analysisAbort:AbortController|null=null;
  let hints:readonly ColorHint[]=[];
  let manualDraft=false,inspectPoint:Point|undefined;
  let localGaps:readonly GapCandidate[]|null=null;
  let analysisError:string|null=null,analyzing=false,excludedAreas:readonly Point[]=[];
  let detailPosition:Point|null=null;
  const manuals=new Map<string,Walls>();
  const makeLabel=(text:string,control:HTMLElement)=>{
    const label=document.createElement('label');label.append(text,control);options.append(label);
  };
  const select=(text:string,entries:readonly [string,string][])=>{
    const control=document.createElement('select');
    for(const [id,name] of entries)control.add(new Option(name,id));
    makeLabel(text,control);
    return control;
  };
  const number=(text:string,value:number,min:number,max:number,unit?:string)=>{
    const control=document.createElement('input');control.type=unit?'range':'number';control.min=String(min);control.max=String(max);control.step='1';control.value=String(value);
    if(unit)control.dataset.unit=unit;
    makeLabel(text,control);
    return control;
  };
  const checkbox=(text:string,initial=false)=>{
    const control=document.createElement('input');control.type='checkbox';control.checked=initial;
    makeLabel(text,control);
    return control;
  };
  const method=select('塗る範囲',[['auto','線画から自動判定'],['color','同じ色'],['line','線をなぞって領域を指定'],['lasso','囲い全体'],['lasso-closed','囲いの中の閉じた領域']]);
  const confirmBeforeFill=checkbox('通常塗りも候補を確認してから適用');
  try{confirmBeforeFill.checked=localStorage.getItem('illustro.fill.confirm-normal')==='true';}catch{}
  confirmBeforeFill.onchange=()=>{
    try{localStorage.setItem('illustro.fill.confirm-normal',String(confirmBeforeFill.checked));}catch{}
  };
  const reference=select('参照する絵',[['active','選んだレイヤー'],['merged','見えている絵の全体'],
    ['layer','指定するレイヤー'],['layers','指定する複数のレイヤー'],
    ['vector','ベクターのパス'],['vector-visible','ベクターの見た目']]);
  reference.value='merged';
  const switcher=document.createElement('div');
  switcher.className='fill-basis';switcher.setAttribute('role','group');switcher.setAttribute('aria-label','塗りの判定');
  const preference='illustro.fill.basis';
  try{if(localStorage.getItem(preference)==='color')method.value='color';}catch{}
  for(const [key,label] of [['auto','領域'],['color','色']] as const){
    const button=document.createElement('button');button.type='button';button.textContent=label;button.dataset.basis=key;
    button.onclick=()=>{
      if(directRunning||running)return;
      method.value=key;method.dispatchEvent(new Event('change'));
    };
    switcher.append(button);
  }
  const extract=document.createElement('button');
  extract.type='button';extract.textContent='白背景を抜いて線画を複製';
  extract.onclick=()=>void work(async()=>{
    stopGesture();await api.extractInk();method.value='auto';forgetAnalysis();armFill();
  });
  const referenceLayer=select('参照するレイヤー',[]);
  const omittedLayer=select('全体参照から外すレイヤー',[]);
  const selectedRefs=document.createElement('div');selectedRefs.className='c06-clipboard-grid';options.append(selectedRefs);
  const destination=select('塗る場所',[['active','選んだレイヤー'],['new','上の新しいレイヤー'],['under','下の新しいレイヤー'],['color-layer','色の名前でレイヤーを作る']]);
  const regionLayers=select('作品に保存した線画領域',[]);
  const view=select('解析の表示',[['regions','色分け'],['walls','境界と補完候補'],['outside','外側と閉領域'],['holes','囲まれた穴'],['original','元の線画']]);
  const tolerance=number('色の近さ・線の濃さ（%）',15,0,100,'%');
  const alphaTolerance=number('透明度の違いの許容範囲（%）',15,0,100,'%');
  const closure=select('隙間を閉じる',[['auto','自動'],['weak','弱'],['strong','強'],['manual','幅を指定'],['off','OFF']]);
  const gap=number('埋める隙間（px）',0,0,32,'px');
  const edge=number('塗りの拡張・縮小（px）',0,-24,24,'px');
  const inspectId=number('調べる領域の番号',1,1,1);
  const mergeTarget=select('つなぐ隣の領域',[]);
  const issue=select('確認する箇所',[]);
  const edgeShape=select('拡張・縮小の角',[['square','角を保つ'],['round','角を丸める']]);
  const diagnostic=checkbox('補完と塗り残しの候補を表示');
  const smooth=checkbox('輪郭を滑らかにする（1pxの薄い縁を追加）');
  const trace=number('なぞりの幅（px）',1,1,25);
  const showHints=checkbox('色指示の線を表示',true);
  const clearHint=checkbox('透明にする指示');
  const hintList=select('取り消す色指示',[]);
  const opacity=number('塗りの濃さ（%）',100,0,100,'%');
  const condition=select('塗る先の画素の条件',[['all','すべて'],['transparent','透明な画素だけ'],['color','指定した元の色に近い画素だけ']]);
  const matchColor=document.createElement('input');matchColor.type='color';
  matchColor.value=/^#[0-9a-f]{6}$/i.test(api.color())?api.color():'#000000';
  makeLabel('塗り替えたい元の色',matchColor);
  matchColor.parentElement!.hidden=true;
  const contiguous=checkbox('続いている部分だけ',true);
  const closedOnly=checkbox('閉じた領域だけ',true);
  const erase=checkbox('指定部分を透明にする');
  const compare=checkbox('比較する解析結果を表示');
  const showBefore=checkbox('塗る前を表示');
  const value=(input:HTMLInputElement)=>Math.max(Number(input.min),Math.min(Number(input.max),input.valueAsNumber||0));
  const usesRegions=()=>method.value==='line'||method.value==='lasso-closed';
  function gapWidth(){
    if(method.value==='color'||method.value==='auto'&&closure.value==='off')return 0;
    if(method.value!=='auto'||closure.value==='manual')return value(gap);
    const doc=api.drawing()?.viewState;
    const size=Math.max(doc?.documentWidth??0,doc?.documentHeight??0);
    const base=Math.min(20,Math.max(8,Math.round(size/160)));
    return closure.value==='weak'?Math.floor(base/2):closure.value==='strong'?Math.min(32,base*2):base;
  }
  const settings=():FillSettings=>({
    method:method.value==='auto'?'line':method.value as FillSettings['method'],tolerance:method.value==='auto'&&condition.value!=='color'?15:value(tolerance),alphaTolerance:value(alphaTolerance),
    matchColor:matchColor.value,gap:gapWidth(),autoGap:method.value==='auto'&&closure.value!=='manual',opacity:value(opacity)/100,
    edge:Math.round(value(edge)),edgeShape:edgeShape.value as 'square'|'round',traceWidth:value(trace),condition:condition.value as 'all'|'transparent'|'color',
    color:api.color(),erase:erase.checked,contiguous:contiguous.checked,closedOnly:closedOnly.checked,antialias:smooth.checked
  });
  function gestureOptions(resolved:ReturnType<typeof interpretFill>|null,requested?:FillIntent):FillSettings{
    if(requested==='lasso')return {...settings(),method:'lasso',gap:0,autoGap:false,closedOnly:false,condition:'all'};
    if(resolved&&method.value==='color')return {...settings(),method:'color',gap:0,colorGesture:resolved};
    return resolved?{...settings(),underpaint:!erase.checked,emptyLoopAsShape:requested==='auto',method:resolved==='loop'?'lasso-closed':'line',closedOnly:resolved!=='single',traceWidth:resolved==='single'?1:value(trace)}:settings();
  }
  // Match a normal tap when warming the index. Raw panel settings lack
  // underpaint: using them always queues a full classification, even when
  // the registered reference proves the outside is the only island.
  function preparationOptions(frame:FillCapture){
    return (intent==='single'||intent==='auto')&&!confirmBeforeFill.checked&&!diagnostic.checked&&
      frame.patchable&&!frame.selection&&!frame.targetMask?gestureOptions('single',intent):settings();
  }
  const activeIds=()=>reference.value==='layers'
    ?[...selectedRefs.querySelectorAll<HTMLInputElement>('input:checked')].map(input=>input.value)
    :referenceLayer.value?[referenceLayer.value]:[];
  function rememberRefs(){
    try{localStorage.setItem('illustro.fill.references.'+api.documentId(),JSON.stringify(activeIds()));}catch{}
  }
  function button(label:string,handler:()=>void|Promise<void>){
    const control=document.createElement('button');control.type='button';control.textContent=label;
    control.onclick=()=>void work(handler);
    actions.append(control);
    return control;
  }
  async function work(handler:()=>void|Promise<void>){
    if(running)return;
    running=true;
    try{sync();await handler();}catch(error){
      if(!(error instanceof Error&&error.name==='AbortError'))output.textContent=error instanceof Error?error.message:String(error);
    }
    finally{running=false;sync();}
  }
  function refreshReferences(replace=false){
    const all=api.references(),id=api.documentId();
    const omitted=omittedLayer.value;
    omittedLayer.replaceChildren(new Option('選択してください',''),
      ...all.filter(item=>item.visible).map(({id,name})=>new Option(name,id)));
    omittedLayer.value=all.some(item=>item.visible&&item.id===omitted)?omitted:'';
    let checked=activeIds();
    if(replace){try{checked=JSON.parse(localStorage.getItem('illustro.fill.references.'+id)??'[]');}catch{checked=[];}}
    if(!Array.isArray(checked))checked=[];
    const vector=reference.value==='vector'||reference.value==='vector-visible';
    referenceLayer.replaceChildren(new Option('選択してください',''),...all.filter(item=>!vector||item.vector).map(({id,name})=>new Option(name,id)));
    const previous=checked[0]??'';
    if(previous&&![...referenceLayer.options].some(option=>option.value===previous))
      referenceLayer.add(new Option('見つからない参照レイヤー',previous));
    referenceLayer.value=previous;
    selectedRefs.replaceChildren(...[...all,...checked.filter(item=>!all.some(row=>row.id===item)).map(id=>({id,name:'見つからない参照レイヤー',vector:false}))].map(({id,name})=>{
      const input=document.createElement('input');input.type='checkbox';input.value=id;input.checked=checked.includes(id);
      input.onchange=()=>{rememberRefs();forgetAnalysis();sync();};
      const label=document.createElement('label');label.append(input,name);
      return label;
    }));
    referenceLayer.parentElement!.hidden=reference.value==='active'||reference.value==='merged'||reference.value==='layers';
    selectedRefs.hidden=reference.value!=='layers';
  }
  function refreshRegionList(){
    const current=regionLayers.value,entries=api.regionLayers();
    regionLayers.replaceChildren(new Option('選択してください',''),...entries.map(entry=>new Option(entry.name,entry.id)));
    regionLayers.value=entries.some(entry=>entry.id===current)?current:'';
  }
  function forgetAnalysis(){detailPosition=null;detailPreview.hidden=true;previewAbort?.abort();previewAbort=null;candidateGeneration++;capture=previousCapture=null;currentGraph=previous=null;saved=undefined;confirmed=false;candidate=null;lastFill=null;pending=null;hints=[];refreshHintList();manualDraft=false;analysisError=null;excludedAreas=[];issue.replaceChildren();excludedGap=-1;localGaps=null;inspectedRegion=0;mergeTarget.replaceChildren();paint();}
  const gapCandidates=()=>localGaps??currentGraph?.candidates??[];
  const sourceAvailable=()=>!saved||api.regionLayers().some(entry=>entry.id===saved?.id&&entry.data===saved.data);
  const graphUsable=()=>!!currentGraph?.hasInk&&currentGraph.count>0;
  function regionAt(graph:RegionGraph,point:Point){
    const x=Math.floor(point.x),y=Math.floor(point.y);
    return x>=0&&x<graph.width&&y>=0&&y<graph.height?graph.labels[y*graph.width+x]!:0;
  }
  function issueList(graph:RegionGraph){
    const list=[new Option('選択してください','')];
    const ignored=new Set(excludedAreas.map(point=>regionAt(graph,point)));
    for(let i=0;i<Math.min(64,graph.candidates.length);i++)list.push(new Option('補完の確認 '+(i+1),'gap:'+i));
    for(let id=1,options=0;id<=graph.count&&options<64;id++){
      if(!graph.external[id]&&!ignored.has(id))continue;
      options++;
      list.push(new Option(ignored.has(id)?'除外した領域 '+id:'外側につながる領域 '+id,'area:'+id));
    }
    issue.replaceChildren(...list);
  }
  // Updating reflected DOM attributes can invalidate the entire open
  // sheet, even when their values haven't changed.
  function hide(hidden:boolean,...nodes:HTMLElement[]){
    for(const node of nodes)if(node.hidden!==hidden)node.hidden=hidden;
  }
  function disable(disabled:boolean,...buttons:HTMLButtonElement[]){
    for(const button of buttons)if(button.disabled!==disabled)button.disabled=disabled;
  }
  let swatchColor='';
  function sync(){
    const busy=running||directRunning,paintColor=api.color();
    hide(api.imageKind()!=='paper',extract);
    disable(busy,extract);
    if(swatchColor!==paintColor){swatchColor=paintColor;swatch.style.background=paintColor;}
    hide(intent==='lasso',behavior,switcher);
    const colorMode=method.value==='color';
    for(const button of switcher.querySelectorAll('button')){
      disable(busy,button);
      const pressed=String(button.dataset.basis===method.value);
      if(button.ariaPressed!==pressed)button.ariaPressed=pressed;
    }
    hide(!colorMode,alphaTolerance.parentElement!,contiguous.parentElement!);
    hide(!!behavior.hidden||method.value!=='auto',closure.parentElement!);
    hide(!!behavior.hidden||colorMode||method.value==='auto'&&closure.value!=='manual',gap.parentElement!);
    hide(method.value==='auto'&&condition.value!=='color',tolerance.parentElement!);

    if(displayDocument!==api.documentId()){
      displayDocument=api.documentId();forgetAnalysis();refreshReferences(true);
    }
    const sourceName=reference.value==='active'?api.targetName():reference.value==='merged'?'表示中の全レイヤー':(()=>{
      const ids=new Set(activeIds());
      return api.references().filter(entry=>ids.has(entry.id)).map(entry=>entry.name).join('、')||'未指定';
    })();
    const outputLayer=destination.value as Destination;
    const color=pending?pendingColor:paintColor;
    const layerName=candidate?.hints?'色指示の彩色':fillLayerName(outputLayer,color);
    const placement=outputLayer==='under'?'の下':'の上';
    const targetName=outputLayer==='active'?api.targetName():api.targetName()+placement+'に「'+layerName+'」を作成';
    context={reference:pending&&candidate?candidate.source.name:sourceName,destination:targetName,pending:!!pending};
    liveText(targets,'参照元 '+context.reference+'　塗り先 '+context.destination);
    api.onContextChanged?.();
    const available=sourceAvailable(),usable=graphUsable();
    liveText(analysisState,analyzing?'解析中…':analysisError?'⚠ 解析エラー '+analysisError:
      !currentGraph?method.value==='auto'?'線画を自動で判定します':'○ 未解析':!usable?'⚠ 無効。境界と領域の両方がある線画を指定してください。':
      !available?'⚠ 保存済みの領域が変更されました。使う版を選び直してください。':
      !confirmed?'○ 確定待ち。問題箇所を確認できます。':
      capture&&!capture.referenceValid()?'△ 元の線画は変更済み。塗りは確定した版を使用します。':
      currentGraph.candidates.length||saved?.data.review==='needs-review'?'△ 確定済み。補完に要確認の箇所があります。':'● 確定済み');
    // Don't present an actionable button when work() cannot accept input.
    if(panel.ariaBusy!==String(busy))panel.ariaBusy=String(busy);
    disable(busy,selectRegion,startFill,continuousFill,coordinateFill,analyzeButton);
    disable(running||!usable||!capture||confirmed,confirmGraph);
    const noIssue=!usable||!issue.value.startsWith('area:')||manualDraft;
    disable(running||noIssue,excludeIssue);
    disable(running,useOrdinary);
    hide(!candidate&&!pending,confirmation,applyPaint,dropPaint);
    disable(running||!pending||!candidate,applyPaint);
    disable(!candidate&&!pending,dropPaint);
    const settled=!running&&!analysisAbort&&!previewAbort;
    hide(settled,stopCalculation);
    disable(settled,stopCalculation);
    liveText(applyPaint,candidate?.asSelection||outputLayer==='active'?'候補を適用':'レイヤーを作成して塗る');

    hide(!lastFill,adjustPaint,finishAdjustment);
    disable(running||!lastFill?.source.canAdjust(),adjustPaint);
    disable(!lastFill,finishAdjustment);
    const noGap=manualDraft||!capture||excludedGap<0,noCandidates=!gapCandidates().length;
    const noVector=capture?.reference!=='vector'&&capture?.reference!=='vector-visible';
    disable(running||noGap,rejectGap,acceptGap);
    disable(running||noCandidates,nextGap,previousGap);
    disable(running||noVector,vectorCompare);
    const noHints=!usable||!confirmed||!available||running;
    disable(noHints,addHint);
    disable(noHints||!hints.length,previewHints);
    disable(!hints.length||running,removeHint);
    disable(!saved||running,persistHints);
    disable(running||manualDraft||!currentGraph||!inspectedRegion||!mergeTarget.value||compare.checked,mergeRegions);
    disable(running||!currentGraph||confirmed,cancelGraph);
    const hasGraph=!!currentGraph;
    // Each group is reached through an action in the preceding state.
    // Keep the analysis and saved-region entry points independent.
    const noOmission=reference.value!=='merged'||omittedLayer.options.length<3;
    hide(noOmission,omittedLayer.parentElement!);
    hide(noOmission||!omittedLayer.value,omitOne);
    hide(regionLayers.options.length<2,useSaved,regionLayers.parentElement!);
    hide(!hasGraph,view.parentElement!,inspectId.parentElement!,extendWall,cutWall);
    hide(!previous,compare.parentElement!);
    hide(!pending,showBefore.parentElement!);
    hide(!hasGraph||issue.options.length<2,issue.parentElement!);
    hide(noIssue,excludeIssue);
    hide(!inspectedRegion||mergeTarget.options.length<2||compare.checked,mergeRegions,mergeTarget.parentElement!);
    hide(!hasGraph||confirmed,cancelGraph);
    hide(!usable||!capture||confirmed,confirmGraph);
    hide(!hasGraph||manualDraft,locateGap);
    hide(noCandidates,nextGap,previousGap);
    hide(noGap,rejectGap,acceptGap);
    hide(noVector,vectorCompare);
    hide(!confirmed||!saved,hintTools);
    hide(!hints.length,hintList.parentElement!,changeHint,moveHint,dragHint,removeHint,previewHints,showHints.parentElement!);
    hide(value(edge)===0,edgeShape.parentElement!);
    hide(!hasGraph&&!analysisError&&!analyzing&&!usesRegions(),analysisState);
  }
  // A tap can arrive before the tool's preview read finishes. Reuse that
  // exact capture once, only for the same source, target and selection.
  let warming:{key:string;read:Promise<FillCapture>}|undefined;
  const read=async(needTarget:boolean,stored?:LineRegions,previewOnly=false)=>{
    const ids=activeIds(),ref=reference.value as Reference,dest=destination.value as Destination,auto=method.value==='auto';
    const capture=()=>api.capture(ref,dest,ids,needTarget,stored,previewOnly,auto);
    if(!auto||stored)return capture();
    const key=JSON.stringify([api.documentId(),api.targetId(),ref,dest,ids,needTarget]);
    if(warming?.key===key){
      const prepared=await warming.read.catch(()=>null);
      if(prepared?.valid())return prepared;
    }
    if(!previewOnly)return capture();
    const task=warming={key,read:capture()};
    try{return await task.read;}finally{if(warming===task)warming=undefined;}
  };
  function paintDetail(){
    const frozen=candidate?.source??(compare.checked&&previousCapture?previousCapture:capture);
    if(!detailPosition||!frozen){detailPreview.hidden=true;return;}
    const pixels=(!showBefore.checked?pending?.pixels:null)??(
      pending&&candidate?.source.target?candidate.source.target:boundaryPixels(frozen.source));
    const context=detailPreview.getContext('2d');
    if(!context){detailPreview.hidden=true;return;}
    const detail=sampleFillDetail(pixels,frozen.width,frozen.height,detailPosition.x,detailPosition.y,64);
    context.putImageData(new ImageData(detail,64,64),0,0);
    detailPreview.hidden=false;
  }
  function paint(){
    const graph=pending&&candidate?.workingGraph?candidate.workingGraph:compare.checked&&previous?previous:currentGraph;
    const frozen=pending&&candidate?candidate.source:compare.checked&&previousCapture?previousCapture:capture;
    hide(!frozen,preview);hide(true,gapZoom);
    if(!frozen){hide(true,detailPreview);return;}
    paintDetail();
    // A higher preview resolution keeps thin line details visible without full-size allocation.
    const {width,height,source}=frozen,scale=Math.min(1,1024/Math.max(width,height));
    const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
    preview.width=w;preview.height=h;
    const context=preview.getContext('2d');
    if(!context)return;
    const image=context.createImageData(w,h);
    const result=showBefore.checked?null:pending;
    const pixels=result?.pixels??(pending&&candidate?.source.target?candidate.source.target:boundaryPixels(source));
    const neighbors=graph&&inspectedRegion?new Set(graph.neighbors.subarray(
      graph.neighborOffsets[inspectedRegion],graph.neighborOffsets[inspectedRegion+1]
    )):null;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const p=Math.floor(y*height/h)*width+Math.floor(x*width/w),at=(y*w+x)*4,id=graph?.labels[p]??0;
      const alpha=pixels[p*4+3]!/255;
      let r=pixels[p*4]!*alpha+240*(1-alpha),g=pixels[p*4+1]!*alpha+240*(1-alpha),b=pixels[p*4+2]!*alpha+240*(1-alpha);
      if(result?.mask){
        const intensity=result.mask.alpha[p]!/255*.42;
        r=r*(1-intensity)+245*intensity;g=g*(1-intensity)+145*intensity;b=b*(1-intensity);
        if(result.diagnostics?.bridges[p]){r=244;g=152;b=30;}
        if(result.diagnostics?.remaining[p]){r=216;g=34;b=149;}
      }else if(!pending&&graph&&view.value!=='original'){
        if(graph.bridges[p]){r=231;g=124;b=26;}
        else if(graph.walls[p]){r=32;g=32;b=35;}
        else if(id===inspectedRegion){r=239;g=130;b=40;}
        else if(neighbors?.has(id)){r=57;g=173;b=206;}
        else if(graph.external[id]){r=207;g=212;b=219;}
        else if(view.value==='holes'){
          if(graph.depth[id]!>=2){r=149;g=100;b=215;}else{r=223;g=223;b=223;}
        }
        else if(view.value==='outside'){r=86;g=148;b=205;}
        else if(view.value==='regions'){r=100+id*37%130;g=115+id*71%115;b=130+id*109%100;}
      }
      image.data[at]=r;image.data[at+1]=g;image.data[at+2]=b;image.data[at+3]=255;
    }
    context.putImageData(image,0,0);
    if(candidate?.points.length&&pending){
      context.strokeStyle='#e11769';context.lineWidth=1.5;
      context.beginPath();
      candidate.points.forEach((point,index)=>{
        const x=point.x*w/width,y=point.y*h/height;
        if(index)context.lineTo(x,y);else context.moveTo(x,y);
      });
      if(method.value.startsWith('lasso'))context.closePath();
      context.stroke();
    }
    if(showHints.checked&&hints.length&&!(pending&&showBefore.checked)){
      context.lineCap='round';
      for(const hint of hints){
        context.strokeStyle=hint.color??'#ed51bf';
        context.setLineDash(hint.color?[]:[5,3]);
        context.lineWidth=Math.max(2,hint.width*scale);
        context.beginPath();
        hint.points.forEach((point,index)=>{
          const x=point.x*w/width,y=point.y*h/height;
          if(index)context.lineTo(x,y);else{context.moveTo(x,y);context.lineTo(x+.01,y);}
        });
        context.stroke();
      }
      context.setLineDash([]);
    }
    const gap=gapCandidates()[excludedGap];
    if(gap&&!pending){
      context.lineWidth=2;context.strokeStyle='#e11769';context.beginPath();
      context.moveTo((gap.from.x+.5)*w/width,(gap.from.y+.5)*h/height);
      for(const p of gap.path??[])context.lineTo((p.x+.5)*w/width,(p.y+.5)*h/height);
      context.lineTo((gap.to.x+.5)*w/width,(gap.to.y+.5)*h/height);context.stroke();
      const zoom=gapZoom.getContext('2d'),length=36;
      if(zoom){
        const source=boundaryPixels(frozen.source);
        const local=zoom.createImageData(length,length),factor=gapZoom.width/length;
        const x0=Math.round((gap.from.x+gap.to.x)/2-length/2),y0=Math.round((gap.from.y+gap.to.y)/2-length/2);
        for(let dy=0;dy<length;dy++)for(let dx=0;dx<length;dx++){
          const x=dx+x0,y=dy+y0,index=(dy*length+dx)*4;
          const inside=x>=0&&x<width&&y>=0&&y<height,offset=(y*width+x)*4;
          const alpha=inside?(source[offset+3]??0)/255:0;
          for(let c=0;c<3;c++)local.data[index+c]=(source[offset+c]??0)*alpha+242*(1-alpha);
          local.data[index+3]=255;
        }
        const small=document.createElement('canvas');small.width=length;small.height=length;
        small.getContext('2d')?.putImageData(local,0,0);
        zoom.imageSmoothingEnabled=false;zoom.drawImage(small,0,0,gapZoom.width,gapZoom.height);
        zoom.strokeStyle='#e11769';zoom.lineWidth=2;zoom.beginPath();
        zoom.moveTo((gap.from.x+.5-x0)*factor,(gap.from.y+.5-y0)*factor);
        for(const p of gap.path??[])zoom.lineTo((p.x+.5-x0)*factor,(p.y+.5-y0)*factor);
        zoom.lineTo((gap.to.x+.5-x0)*factor,(gap.to.y+.5-y0)*factor);zoom.stroke();
        gapZoom.hidden=false;
      }
    }
  }
  async function analyze(points?:readonly Point[],remove=false,stored?:LineRegions,restoring=false,preserveInk=false,recordDecision=false){
    analysisAbort?.abort();
    const abort=new AbortController();analysisAbort=abort;
    analyzing=true;analysisError=null;sync();
    output.textContent='線画を解析しています。';
    try{
      // A manual brush edit changes boundary geometry, not the reference
      // artwork. Reuse its validated capture instead of recapturing 4K pixels.
      const reusable=!!points&&!stored&&capture?.valid()&&capture.referenceValid()?capture:null;
      const source=reusable??await read(false,stored);
      const old=restoring?stored?.manual??[]:manuals.get(source.key)??stored?.manual??[];
      const manual=points?[...old,{points,remove,...(preserveInk?{preserveInk:true}:{})}]:old;
      const current=settings();
      if(!recordDecision&&points&&reusable&&currentGraph&&source===capture&&
         current.tolerance===graphTolerance&&current.gap===graphGap&&
         isManualBoundaryNoop(currentGraph,points,remove,preserveInk)){
        output.textContent='ここはすでに同じ境界になっています。再解析は不要です。';
        return;
      }
      const unchangedSource=!recordDecision&&!!points&&!!reusable&&!!currentGraph&&source===capture&&
        current.tolerance===graphTolerance&&current.gap===graphGap;
      const patched=unchangedSource&&!preserveInk
        ?(remove?tryIncrementalBoundaryRemoval(currentGraph!,points!):tryIncrementalBoundaryAddition(currentGraph!,points!)):null;
      // Simple edits stay local; splits/merges relabel affected components in
      // the worker. Unsupported bridge changes retain the full analyzer.
      let response:Awaited<ReturnType<typeof runFill>>=patched?{graph:patched}:unchangedSource&&!preserveInk
        ?await runFill({type:'graph-edit',graph:currentGraph!,points:points!,remove},abort.signal):{};
      if(!response.graph)response=await runFill({
        type:'graph',source:boundaryPixels(source.source),width:source.width,height:source.height,
        settings:current,manual
      },abort.signal);
      if(!source.valid()||!response.graph)throw Error('参照元が変わりました。もう一度解析してください。');
      manuals.set(source.key,manual);
      previous=capture?.key===source.key?currentGraph:null;
      previousCapture=previous?capture:null;
      currentGraph=response.graph;capture=source;graphTolerance=current.tolerance;graphGap=current.gap;
      compare.checked=false;compare.disabled=!previous;confirmed=restoring;manualDraft=!!points;excludedGap=-1;localGaps=null;inspectedRegion=0;inspectPoint=undefined;mergeTarget.replaceChildren();candidate=null;pending=null;
      inspectId.max=String(Math.max(1,currentGraph.count));
      if(restoring&&stored){hints=stored.hints??[];excludedAreas=stored.excluded??[];refreshHintList();}
      issueList(currentGraph);
      paint();
      const outside=currentGraph.external.reduce((sum,x)=>sum+x,0);
      output.textContent=(confirmed?'保存済み':'確認待ち')+' '+source.name+'。閉領域 '+(currentGraph.count-outside)+' 件、外側 '+outside+' 件。';
    }catch(error){
      if(!(error instanceof Error&&error.name==='AbortError'))
        analysisError=error instanceof Error?error.message:String(error);
      throw error;
    }
    finally{analyzing=false;if(analysisAbort===abort)analysisAbort=null;sync();}
  }
  function stopGesture(){
    gestureEpoch++;endLiveGesture?.();endLiveGesture=null;
    gesture?.setCanvasEditGesture(null);gesture=null;
  }
  let idleTimer=0,warmEpoch=0;
  // A brush commit schedules no read on the stroke path. Only after a pause,
  // recheck input, target, document and settings before preparing a plain layer.
  function afterStroke(){
    const epoch=++warmEpoch;clearTimeout(idleTimer);
    if(method.value!=='auto'||reference.value!=='active'||destination.value!=='active')return;
    const drawing=api.drawing(),id=api.targetId();
    if(!drawing)return;
    const ready=()=>epoch===warmEpoch&&drawing===api.drawing()&&api.targetId()===id&&!drawing.deferBackground&&
      !drawing.hasPendingStrokes&&!gesture&&!directRunning&&!running&&method.value==='auto'&&
      reference.value==='active'&&destination.value==='active'&&!document.hidden;
    idleTimer=window.setTimeout(()=>{
      const warm=async()=>{
        if(!ready())return;
        try{
          const frame=await read(true,undefined,true);
          if(!frame.valid()||!ready())return;
          await runFill({type:'prepare-lines',source:frame.source,width:frame.width,height:frame.height,settings:preparationOptions(frame)});
        }catch{/* Interaction will obtain a fresh reference if needed. */}
      };
      if('requestIdleCallback' in window)window.requestIdleCallback(()=>void warm());
      else void warm();
    },360);
  }
  function onCanvas(label:string,complete:(points:readonly Point[],prepared:FillCapture|undefined,current:()=>boolean)=>Promise<void>,closed=false,traceColor='#ffb742',liveFill=false,asSelection=false,repeatDirect=false){
    stopGesture();
    const epoch=gestureEpoch;
    const drawing=api.drawing();
    if(!drawing)throw Error('作品を開いてください。');
    const graph=liveFill&&method.value==='line'&&confirmed&&currentGraph&&capture?.referenceValid()&&
      value(tolerance)===graphTolerance&&value(gap)===graphGap?currentGraph:null;
    const previewColor=liveFill&&(method.value==='auto'||method.value==='color');
    const sourceKey=()=>JSON.stringify([reference.value,destination.value,activeIds()]);
    const initialSourceKey=sourceKey(),previewId=crypto.randomUUID();
    const abort=new AbortController();
    let prepared:FillCapture|undefined,context:LiveBoundary|undefined;
    let preparing=false,previewTimer=0,tapTimer=0;
    let sentContext=false,inFlight=false,version=0,frame=0,stroke=0;
    let displayed=false,lastTap='';
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;void calculate();});};
    let latestPoints:readonly Point[]=[];
    const sourceValid=()=>!!prepared?.valid()&&initialSourceKey===sourceKey()&&previewColor;
    const calculate=async()=>{
      if(!context||!latestPoints.length||inFlight||!sourceValid()||abort.signal.aborted)return;
      const request=version,started=stroke;
      const resolved=!previewColor?null:interpretFill(latestPoints,intent,drawing?.viewState?.zoom??1);
      // The commit uses only the down point for a tap. Tiny hand movement
      // over a boundary must not preview a second island.
      const points=resolved==='single'?latestPoints.slice(0,1):latestPoints;
      const options=gestureOptions(resolved,intent);
      const tap=resolved==='single'?JSON.stringify([points[0],options]):'';
      if(tap&&displayed&&lastTap===tap)return;
      inFlight=true;
      try{
        // The normal overlay only needs island coverage. A switch to
        // erasing, locking or colour matching needs the original pixels.
        if(!context.target&&prepared?.targetTiles&&previewNeedsTarget(options,context.alphaLocked)){
          context={...context,target:prepared.target};sentContext=false;
        }
        let result=await runFill({type:'live-fill',id:previewId,settings:options,points,refresh:!displayed,
          ...(!sentContext?{context}:{})},abort.signal);
        if(started!==stroke)return;
        sentContext=!result.localPreview;
        if(result.previewMissing){
          result=await runFill({type:'live-fill',id:previewId,settings:options,points,context},abort.signal);
          if(started!==stroke)return;
          sentContext=!result.localPreview;
        }
        // A newer point can supersede the first reply before it was
        // displayed. Do not let an "unchanged" hit suppress that frame.
        if(result.preview)displayed=false;
        if(request===version&&started===stroke&&latestPoints.length&&result.preview&&epoch===gestureEpoch&&gesture===drawing&&sourceValid()&&
           JSON.stringify(options)===JSON.stringify(gestureOptions(resolved,intent))){
          const {pixels,width,height}=result.preview;
          displayed=true;lastTap=tap;
          drawing.showFillGesturePreview(new ImageData(pixels,width,height));
        }
      }catch(error){
        if(epoch===gestureEpoch&&!(error instanceof Error&&error.name==='AbortError'))
          output.textContent='塗る範囲の表示を省略しました。指を離すと塗り候補を計算できます。';
      }finally{
        inFlight=false;
        if(request!==version&&latestPoints.length&&!abort.signal.aborted)schedule();
      }
    };
    const regionTrace=new LiveRegionTrace();
    let previewPixels:Uint8ClampedArray<ArrayBuffer>|undefined;
    let lastRoute:FillIntent|undefined;
    const route=(points:readonly Point[])=>interpretFill(points,intent,drawing.viewState?.zoom??1);
    // A second finger cancels the trace before the history shortcut runs.
    // Invalidate queued frames AND replies already in flight, even if Undo
    // later returns to the same revision. Keep the tool armed for the next tap.
    const resetTrace=()=>{
      clearTimeout(tapTimer);clearTimeout(previewTimer);previewTimer=0;
      cancelAnimationFrame(frame);frame=0;
      latestPoints=[];version++;stroke++;sentContext=false;lastRoute=undefined;
      displayed=false;lastTap='';
    };
    const update=(points:readonly Point[])=>{
      if(previewColor){
        const next=route(points);
        if(lastRoute!==next){
          drawing.showFillGesturePreview(null);
          displayed=false;lastRoute=next;
        }
      }
      latestPoints=points;
      if(prepared&&!sourceValid()){
        if(repeatDirect){
          // An asynchronously captured live preview can become stale after a
          // completed fill. Ignore that preview without cancelling live input.
          prepared=undefined;context=undefined;sentContext=false;displayed=false;
          drawing.showFillGesturePreview(null);
          if(!preparing&&!previewTimer)previewTimer=window.setTimeout(prepare,55);
          return;
        }
        stopGesture();output.textContent='作品が変わったため塗りの入力を終了しました。';
        return;
      }
      if(graph){
        if(!regionTrace.update(graph,points,value(trace),closedOnly.checked))return;
        if(!regionTrace.selected.size){
          drawing.showFillGesturePreview(null);
          return;
        }
        const image=renderLiveRegionPreview(graph,regionTrace.selected,512,previewPixels);
        previewPixels=image.pixels;
        drawing.showFillGesturePreview(new ImageData(image.pixels,image.width,image.height));
      }else if(previewColor){
        version++;
        if(context){
          clearTimeout(tapTimer);
          // The shortcut accepts another finger within 140 ms. Defer only
          // the tap overlay during this window, never the actual pointer-up.
          const fingerTap=drawing.editingWithFinger&&lastRoute==='single';
          if(points.length===1||fingerTap)tapTimer=window.setTimeout(()=>void calculate(),fingerTap?145:40);
          else schedule();
        }
        else if(!preparing&&!previewTimer)previewTimer=window.setTimeout(prepare,55);
      }
    };
    gesture=drawing;
    endLiveGesture=()=>{cancelAnimationFrame(frame);clearTimeout(tapTimer);clearTimeout(previewTimer);abort.abort();releaseLiveFillPreview(previewId);};
    liveText(output,previewColor?label
      :graph?label+' 青い仮表示は目安です。正確な結果は指を離した後に計算します。':label);
    // Admit pointer input immediately. Capturing a 4K reference image must
    // never hold the gesture setup hostage; a late preview is simply skipped.
    drawing.setCanvasEditGesture({holdFill:repeatDirect,path:closed,width:usesRegions()?value(trace):2,color:traceColor,
      queueInputWhileBusy:()=>repeatDirect&&(drawing.hasPendingStrokes||directRunning&&!!directSession&&directIdentity()===directSession),
      ...(graph||previewColor?{update,cancel:()=>{resetTrace();drawing.showFillGesturePreview(null);}}:{}),
      ...(previewColor?{fillLoop:(points:readonly Point[])=>route(points)==='loop'}:{}),
      complete:points=>{
        if(repeatDirect){
          // BrushSurface remains armed across pointer-up; recreating the
          // gesture introduces a gap during which rapid taps can disappear.
          if(previewColor&&route(points)!==lastRoute)drawing.showFillGesturePreview(null);
          resetTrace();
          if(points.length)void complete(points,sourceValid()?prepared:undefined,()=>true);
          return;
        }
        const reusable=sourceValid()?prepared:undefined;
        stopGesture();
        const completedEpoch=gestureEpoch;
        if(points.length)void work(()=>complete(points,reusable,()=>completedEpoch===gestureEpoch&&drawing===api.drawing()));
      }});
    if(previewColor&&method.value==='auto'&&!asSelection&&!lastFill?.source.canAdjust()){
      // Issue the GPU read before the browser spends a frame laying out
      // the tool sheet. The run is still guarded by the gesture's signal.
      queueMicrotask(()=>prepare(true));
    }
    function prepare(warm=false){
      previewTimer=0;
      if(abort.signal.aborted||!warm&&!latestPoints.length||directRunning)return;
      preparing=true;
      void read(!asSelection,undefined,true).then(source=>{
        if(epoch!==gestureEpoch||gesture!==drawing||drawing!==api.drawing()||!source.valid()||initialSourceKey!==sourceKey())return;
        prepared=source;
        context={source:source.source,target:source.targetTiles?null:source.target,width:source.width,height:source.height,
          selection:asSelection?null:intersectFillMasks(source.selection,source.targetMask),
          alphaLocked:source.alphaLocked,asSelection,displayColor:true};
        if(warm&&!directRunning&&!latestPoints.length){
          void runFill({type:'prepare-lines',source:source.source,width:source.width,height:source.height,settings:preparationOptions(source)}).catch(()=>{});
        }
        if(latestPoints.length)update(latestPoints);
      }).catch(()=>{
        if(!warm&&epoch===gestureEpoch&&gesture===drawing)
          output.textContent='仮表示の準備は省略しました。塗りの確定はそのまま利用できます。';
      }).finally(()=>{preparing=false;});
    }
  }
  const candidateValid=(item:Candidate)=>item.adjustment?item.source.canAdjust():item.source.valid();
  async function refreshCandidate(){
    const request=++candidateGeneration;
    previewAbort?.abort();
    const abort=new AbortController();
    previewAbort=abort;
    pending=null;paint();
    if(!candidate||!candidateValid(candidate))throw Error('塗る対象が変わりました。');
    const edit=candidate,{source,asSelection}=edit;
    const resolved=edit.intent?interpretFill(edit.points,edit.intent,edit.zoom):null;
    const points=resolved==='single'?edit.points.slice(0,1):edit.points;
    const options=edit.captured??gestureOptions(resolved,edit.intent);
    if(resolved==='loop'&&points.length<3)throw Error('囲いには3点以上の軌跡が必要です。');
    if(options.erase&&destination.value!=='active'&&!asSelection)
      throw Error('透明にする場合は、既存のレイヤーを選んでください。');
    const selection=intersectFillMasks(source.selection,source.targetMask);
    let graph=!resolved&&usesRegions()?edit.savedGraph??currentGraph:null;
    if(edit.adjustment&&graph){
      const key=options.tolerance+':'+options.gap;
      if(edit.workingGraphKey!==key){
        if(options.tolerance!==graphTolerance||options.gap!==graphGap){
          const result=await runFill({type:'graph',source:boundaryPixels(source.source),width:source.width,height:source.height,settings:options,manual:edit.manual??[]},abort.signal);
          if(!result.graph)throw Error('調整した線画領域を作れませんでした。');
          graph=result.graph;
        }
        if(edit.workingGraphKey||graph!==edit.savedGraph){edit.excluded=[];edit.included=[];}
        edit.workingGraph=graph;edit.workingGraphKey=key;
      }
      graph=edit.workingGraph??graph;
    }
    const excluded=graph?[...edit.excluded,...excludedAreas.map(point=>regionAt(graph!,point)).filter(Boolean)]:edit.excluded;
    const sparse=directRunning&&!edit.adjustment&&!asSelection&&!diagnostic.checked&&source.patchable;
    const tiles=sparse&&!edit.hints&&(!options.condition||options.condition==='all')?source.targetTiles:undefined;
    const input={source:source.source,target:tiles?null:source.target,width:source.width,height:source.height,settings:{...options,excluded},alphaLocked:source.alphaLocked};
    if(edit.hints&&!graph)throw Error('色指示に使う線画領域が見つかりません。');
    // A second colour on the exact same tap may reuse the last committed
    // mask. Check the immutable boundary image as well as the revision:
    // a reference list can change while the document head stays the same.
    const key=sparse&&resolved==='single'&&options.method==='line'&&options.underpaint&&
      options.condition==='all'&&!selection&&!graph&&!edit.hints&&!source.alphaLocked&&
      !edit.excluded.length&&!edit.included.length
        ?JSON.stringify([source.key,Math.floor(points[0]!.x),Math.floor(points[0]!.y),{...options,color:null}]):null;
    const reuse=key&&painted?.repeat?.key===key&&painted.source.source===source.source&&painted.source.canAdjust()
      ?painted.repeat.runs:null;
    const result:Awaited<ReturnType<typeof runFill>>=reuse?{runs:reuse}:await (edit.hints&&graph?runFill({...input,source:boundaryPixels(input.source),type:'hints',graph,hints:edit.hints,selection},abort.signal):
      runFill({...input,type:'fill',sparse,graph,selection:asSelection?null:selection,
        settings:{...input.settings,included:edit.included},points,
        output:asSelection?'selection':'pixels',diagnostics:diagnostic.checked},abort.signal));
    if(candidate!==edit||request!==candidateGeneration||!candidateValid(edit))return;
    pending=result;
    if(key&&result.runs)pending.repeatKey=key;
    const ink=options.underpaint&&!source.alphaLocked&&!asSelection?source.ink:undefined;
    if(ink&&result.mask&&source.target){
      const patch=paintRuns(source.target,source.width,source.height,packMask(result.mask),options,false,ink);
      if(patch){
        const pixels=new Uint8ClampedArray(source.target);
        for(const tile of patch.next){
          const [x,y]=tile.key.split(',').map(n=>128*Number(n)) as [number,number];
          for(let j=0;j<128&&y+j<source.height;j++)
            pixels.set(tile.pixels.subarray(j*512,j*512+Math.min(128,source.width-x)*4),((y+j)*source.width+x)*4);
        }
        pending.pixels=pixels;
      }else pending.pixels=null;
    }
    if(result.runs&&(tiles||input.target)){
      const start=performance.now();
      const patch=paintRuns(tiles??input.target!,source.width,source.height,result.runs,options,source.alphaLocked,ink);
      if(patch){
        pending.patch=patch;
        if(patch.overlay)pending.opaque=patch.overlay.runs;
      }
      if(performance.getEntriesByName('illustro-profile').length)performance.measure('fill-paint',{start});
    }
    pendingColor=options.color;if(previewAbort===abort)previewAbort=null;
    // A direct fill is committed in this task. Only build the candidate
    // thumbnail for the explicit confirmation and diagnostic paths.
    if(!directRunning||diagnostic.checked)paint();
    liveText(output,diagnostic.checked
      ?'オレンジは補った隙間、ピンクは縁の未塗り候補です。範囲と角を調整して適用できます。'
      :'塗り候補を表示しました。範囲や濃さを調整してから適用できます。');
  }
  async function fill(points:readonly Point[],asSelection:boolean,prepared?:FillCapture,current=()=>true,queued?:{intent:FillIntent;options:FillSettings;zoom:number}){
    const options=queued?.options??settings();
    if(options.erase&&destination.value!=='active'&&!asSelection)throw Error('透明にする場合は、既存のレイヤーを選んでください。');
    if(usesRegions()&&(!graphUsable()||!currentGraph||!capture||!confirmed||options.tolerance!==graphTolerance||options.gap!==graphGap))
      throw Error('先に「線画を解析・更新」で候補を作り、領域を確定してください。');
    if(usesRegions()){
      if(saved&&!api.regionLayers().some(item=>item.id===saved?.id&&item.data===saved.data))
        throw Error('保存した線画領域が変更されました。使う版を選び直してください。');
      if(!saved&&!capture?.referenceValid())throw Error('元の線画が変わりました。解析を更新してください。');
    }
    const source=prepared?.valid()?prepared:await read(!asSelection,usesRegions()?saved?.data:undefined);
    if(!current())return;
    if(usesRegions()&&(!currentGraph||source.width!==currentGraph.width||source.height!==currentGraph.height||source.key!==capture?.key))
      throw Error('塗る作品と解析した線画の版が一致しません。');
    lastFill=null;
    candidate={source,points,asSelection,
      ...(method.value==='auto'||method.value==='color'?{intent:queued?.intent??intent,...(queued?{captured:queued.options}:{}),zoom:queued?.zoom??api.drawing()?.viewState?.zoom??1}:{}),excluded:[],included:[],
      ...(usesRegions()&&currentGraph?{savedGraph:currentGraph,manual:manuals.get(source.key)??[]}:{} )};
    await refreshCandidate();
  }
  const omitOne=button('表示中の絵から1枚を除外して参照',()=>{
    const all=api.references(),ids=visibleFillReferenceIds(all,omittedLayer.value);
    reference.value='layers';refreshReferences();
    for(const input of selectedRefs.querySelectorAll<HTMLInputElement>('input'))input.checked=ids.includes(input.value);
    rememberRefs();forgetAnalysis();sync();
    output.textContent='表示中のレイヤーから選んだ1枚を外しました。参照元を確認してから塗ってください。';
  });
  const retryShape=document.createElement('button');
  retryShape.type='button';retryShape.hidden=true;retryShape.textContent='投げ縄で塗る';
  function clearRetry(){retryShape.hidden=true;retryShape.onclick=null;}
  const directQueue:{selection:MaskData|null;intent:FillIntent;options:FillSettings;zoom:number;points:Point[];prepared:FillCapture|undefined}[]=[];
  let directRunning=false,directSession:string|null=null,directGeneration=0,directTargetId:string|null=null;
  // A queued fill belongs to one work, one selected layer and one exact set of options.
  const directIdentity=()=>JSON.stringify([api.documentId(),api.targetId(),method.value,
    reference.value,destination.value,activeIds()]);
  function dropQueuedFills(reason:string){
    directQueue.length=0;directSession=null;directTargetId=null;directGeneration++;
    output.textContent=reason;
  }
  async function processDirectQueue(){
    if(directRunning)return;
    directRunning=true;const generation=directGeneration;
    let applied=0,skipped=0,reason='',cleanFinish=false;
    sync();
    try{
      // A tap immediately after closing a contour belongs to the completed
      // stroke. Wait for the worker to finish it before reading the reference.
      const drawing=api.drawing();
      if(drawing?.hasPendingStrokes)await drawing.settleStrokes();
      if(drawing!==api.drawing())return;
      while(directQueue.length){
        if(generation!==directGeneration||!directSession||directIdentity()!==directSession){
          dropQueuedFills('塗り先または設定が変わったため、待機中の塗りを取り消しました。');break;
        }
        const queued=directQueue.shift()!,{points,prepared}=queued,expected=directSession;
        if(queued.selection!==api.selection()){
          output.textContent='選択範囲が変わったため、以前の範囲への塗りを見送りました。';
          if(!directQueue.length){directSession=null;break;}
          continue;
        }
        liveText(output,'塗り処理中・残り'+(directQueue.length+1)+'件');
        const previousFill=lastFill;
        let miss:NoFillRegion|undefined;
        try{
          await fill(points,false,prepared,()=>directGeneration===generation&&directIdentity()===expected,queued);
        }catch(error){
          if(!(error instanceof NoFillRegion))throw error;
          miss=error;
        }
        if(directGeneration!==generation||directIdentity()!==expected){
          candidate=null;pending=null;paint();
          dropQueuedFills('塗り先または設定が変わったため、古い塗り候補を破棄しました。');break;
        }
        if(!candidate||!pending?.pixels&&!pending?.patch){
          if(candidate&&queued.intent==='loop'&&points.length>=3&&!directQueue.length){
            const source=candidate.source;
            retryShape.hidden=false;
            retryShape.onclick=()=>{
              clearRetry();
              if(!source.valid()||!source.referenceValid()||directIdentity()!==expected){
                output.textContent='塗り先が変わりました。囲い直してください。';return;
              }
              directSession=expected;directTargetId=api.targetId();
              directQueue.push({selection:queued.selection,zoom:queued.zoom,points,prepared:source,intent:'lasso',options:{...queued.options,
                method:'lasso',gap:0,autoGap:false,closedOnly:false,condition:'all'}});
              void processDirectQueue();
            };
          }
          // A tap on ink or a repeat in the same colour is a local miss,
          // not a failure of later taps. Keep the last editable fill.
          if(!candidate||!candidateValid(candidate))throw Error('塗る対象が変わりました。');
          reason=miss?.message??'塗りつぶせる画素がありませんでした。';
          skipped++;
          candidate=null;pending=null;paint();
          if(previousFill?.source.canAdjust())lastFill=previousFill;
          continue;
        }
        await applyCandidate();applied++;
        // A new paint layer becomes selected after each commit. For queued taps,
        // restore the ORIGINAL reference layer before resolving the next source.
        if(destination.value!=='active'&&directQueue.length&&directTargetId){
          api.selectTargetForQueuedFill(directTargetId);
        }
        liveText(output,'塗り処理中・残り'+directQueue.length+'件');
      }
      cleanFinish=!directQueue.length&&!!directSession&&!skipped;
      if(!directQueue.length&&directSession)liveText(output,!skipped?'連続塗りを反映しました。':
        applied?applied+'件を塗りました。変更のない'+skipped+'件は見送りました。':reason);
    }catch(error){
      candidate=null;pending=null;paint();directQueue.length=0;
      output.textContent=error instanceof Error?error.message:String(error);
    }finally{
      if(gesture&&!gesture.inputActive)gesture.showFillGesturePreview(null);
      previewAbort=null;directRunning=false;directSession=null;directTargetId=null;directQueue.length=0;sync();
      if(gesture&&panel.open&&!candidate&&(method.value==='color'||method.value==='auto')&&!gesture.inputActive){
        const message=output.textContent;
        armFill();
        // Re-arming clears the preview label. Keep failures and partial
        // results visible without a modal interruption.
        if(message&&!cleanFinish)output.textContent=message;
      }
    }
  }
  function enqueueDirect(points:readonly Point[],prepared?:FillCapture){
    clearRetry();
    const identity=directIdentity();
    if(directSession&&directSession!==identity){
      dropQueuedFills('設定・対象が変わったため、前の待機入力を破棄しました。新しい入力は処理終了後に受け付けます。');
      return;
    }
    if(directQueue.length>=32){
      output.textContent='塗りの待機は32件までです。先に進行中の塗りを反映してください。';
      return;
    }
    directSession??=identity;
    directTargetId??=api.targetId();
    const zoom=api.drawing()?.viewState?.zoom??1;
    const options=gestureOptions(interpretFill(points,intent,zoom),intent);
    directQueue.push({selection:api.selection(),points:[...points],prepared,intent,options,zoom});
    liveText(output,'塗り処理中・残り'+directQueue.length+'件');
    if(!directRunning)void processDirectQueue();
  }
  function armFill(){
    const direct=(method.value==='auto'||method.value==='color'||method.value==='line')&&!confirmBeforeFill.checked;
    onCanvas('',async(points,source,current)=>{
      if(direct){
        if(candidate&&pending&&!directRunning){output.textContent='前の候補を適用するか、取り消してください。';return;}
        enqueueDirect(points,source);return;
      }
      await fill(points,false,source,current);
    },method.value.startsWith('lasso'),'#ffb742',true,false,direct);
  }
  const startFill=button('キャンバスで塗る',armFill);
  const continuousFill=button('閉じた領域を連続塗り',async()=>{
    // First-time use must prepare the region graph, without writing a
    // separate analysis layer into the work or accepting uncertain repairs.
    stopGesture();
    method.value='line';
    closedOnly.checked=true;
    const current=settings();
    if(manualDraft){
      more.show(true);
      output.textContent='境界の手直しを確定するか取り消してから、連続塗りを開始してください。';
      return;
    }
    const reusable=!!currentGraph&&!!capture&&confirmed&&sourceAvailable()&&
      (capture.referenceValid()||!!saved)&&current.tolerance===graphTolerance&&current.gap===graphGap;
    if(!reusable){
      if(saved)forgetAnalysis();
      await analyze();
      if(!currentGraph||!capture||!capture.referenceValid()||!graphUsable()||
         !currentGraph.external.some((outside,id)=>id>0&&!outside)){
        more.show(true);
        throw Error('閉じた領域が見つかりません。線画を確認してください。');
      }
      if(currentGraph.candidates.length){
        more.show(true);
        output.textContent='隙間補完の候補を確認し、線画領域を確定してから連続塗りを開始してください。';
        return;
      }
      // No inferred bridges: the graph contains only actual enclosed ink.
      confirmed=true;
    }
    if(!currentGraph||!currentGraph.external.some((outside,id)=>id>0&&!outside))
      throw Error('閉じた領域が見つかりません。');
    sync();
    armFill();
    output.textContent='閉じた領域だけを通過順に選びます。外側は塗りません。自由に塗る場合は方式を「同じ色」に戻してください。';
  });
  const selectRegion=button('領域を選択範囲にする',()=>onCanvas('選びたい領域をタップしてください。',(points,source,current)=>fill(points,true,source,current),method.value.startsWith('lasso'),'#ffb742',true,true));
  const coordinateFill=button('座標で塗る場所を指定',async()=>{
    const drawing=api.drawing(),documentId=api.documentId();
    if(!drawing)throw Error('作品を開いてください。');
    const {width,height}=drawing.displayDiagnostics.document;
    const coordinates=await appPrompt('左上からの横と縦の座標（px）を入力してください。', '0, 0',{
      validate:value=>{
        const parts=value.trim().split(/[\s,、]+/).map(Number),[x,y]=parts;
        return parts.length===2&&parts.every(Number.isInteger)&&x!>=0&&y!>=0&&x!<width&&y!<height
          ?null:'作品に収まる整数の座標を指定してください。';
      }
    });
    if(coordinates===null||drawing!==api.drawing()||api.documentId()!==documentId)return;
    const [x,y]=coordinates.trim().split(/[\s,、]+/).map(Number);
    stopGesture();
    await fill([{x:x!+.5,y:y!+.5}],false);
  });
  async function applyCandidate(){
    if(!candidate||!candidateValid(candidate))throw Error('塗る対象が変わりました。');
    const {source,asSelection}=candidate;
    const epoch=gestureEpoch;
    if(asSelection&&pending?.mask)source.select(pending.mask);
    else if(pending?.pixels||pending?.patch){
      const target=saved;
      if(candidate.hints){
        if(!target||!api.regionLayers().some(item=>item.id===target.id&&item.data===target.data))
          throw Error('保存した領域を開き直してください。');
        await source.apply(pending.pixels!,pendingColor,{id:target.id,recipe:{...target.data,hints:candidate.hints}});
        saved=api.regionLayers().find(entry=>entry.id===target.id);
        lastFill=null;
      }else{
        const {mask,runs,patch,opaque,repeatKey}=pending,applied=candidate;
        await source.apply(pending.pixels??null,pendingColor,undefined,patch,applied.intent&&method.value==='auto'&&!(applied.captured?.erase??erase.checked)?source.source:undefined,opaque);
        painted=mask||runs?{source,mask:()=>mask??expandMask(runs!,source.width,source.height),
          ...(runs&&repeatKey?{repeat:{key:repeatKey,runs}}:{})}:null;
        lastFill={...applied,adjustment:true};
      }
    }else throw Error('変更される画素がありません。');
    candidate=null;pending=null;paint();
    if(!gesture&&epoch===gestureEpoch&&!asSelection&&(method.value==='color'||method.value==='auto'))armFill();
    liveText(output,asSelection?'領域を選択しました。':'塗りを反映しました。すぐに直すには「直前の塗りを調整」を押してください。');
  }
  const applyPaint=button('候補を適用',applyCandidate);
  const adjustPaint=button('直前の塗りを調整',async()=>{
    if(!lastFill?.source.canAdjust())throw Error('別の編集を開始したため、直前の塗りを置き換えられません。');
    candidate={...lastFill};await refreshCandidate();
    if(candidate)delete candidate.captured;
  });
  const finishAdjustment=button('直前の調整を終える',()=>{
    if(candidate?.adjustment){candidate=null;pending=null;paint();}
    lastFill=null;
    output.textContent='直前の塗りの調整を終了しました。';
  });
  const dropPaint=button('塗り候補を取り消す',()=>{previewAbort?.abort();candidateGeneration++;candidate=null;pending=null;paint();output.textContent='塗り候補を取り消しました。';});
  // This control bypasses work() so cancellation remains responsive while busy.
  const stopCalculation=document.createElement('button');
  stopCalculation.type='button';
  stopCalculation.textContent='計算を中止';
  stopCalculation.onclick=()=>{
    stopGesture();previewAbort?.abort();analysisAbort?.abort();
    dropQueuedFills('塗りつぶしと待機入力を取り消しました。');
    previewAbort=null;analysisAbort=null;
    candidateGeneration++;candidate=null;pending=null;
    output.textContent='塗りつぶしの計算を中止しました。';
    paint();sync();
  };
  toolConfirmation(applyPaint,'apply',2);
  toolConfirmation(dropPaint,'cancel',2);
  toolConfirmation(stopCalculation,'cancel',1);
  actions.append(stopCalculation);
  const analyzeButton=button('線画を解析・更新',async()=>{await analyze();confirmed=false;});
  const vectorCompare=button('ベクターのパスと見た目を比較',async()=>{
    const original=capture;
    if(!original||!currentGraph||!(original.reference==='vector'||original.reference==='vector-visible'))
      throw Error('ベクターの線画レイヤーを選んで解析してください。');
    const other=original.reference==='vector'?'vector-visible':'vector';
    const alternate=await read(false,{reference:other,sourceRevision:original.revision,sources:original.sourceIds,
      tolerance:graphTolerance,gap:graphGap,manual:manuals.get(original.key)??[]});
    const response=await runFill({type:'graph',source:boundaryPixels(alternate.source),width:original.width,height:original.height,
      settings:{...settings(),tolerance:graphTolerance,gap:graphGap},manual:manuals.get(original.key)??[]});
    if(!alternate.valid()||capture!==original||!response.graph)throw Error('参照元が変わりました。');
    previous=response.graph;previousCapture=alternate;compare.disabled=false;compare.checked=true;
    paint();
    output.textContent='比較中 '+(other==='vector'?'パスを細い線として表示':'線幅・線種・塗り・マスクを含む見た目')+'。チェックを外すと採用する方式に戻ります。';
  });
  const confirmGraph=button('線画領域を確定・保存',async()=>{
    const source=capture;
    const isFrozen=!!saved&&source?.revision===saved.data.sourceRevision&&api.regionLayers().some(item=>item.id===saved?.id&&item.data===saved.data);
    if(!source||!currentGraph||!source.referenceValid()&&!isFrozen)throw Error('参照元が変わったため、解析を更新してください。');
    const recipe:LineRegions={sourceRevision:source.revision,sources:source.sourceIds,reference:source.reference,
      tolerance:graphTolerance,gap:graphGap,manual:manuals.get(source.key)??[],hints,excluded:excludedAreas,
      review:currentGraph.candidates.length?'needs-review':'reviewed'};
    const id=await api.saveRegion(recipe,saved?.id);
    saved=api.regionLayers().find(entry=>entry.id===id);confirmed=true;manualDraft=false;refreshRegionList();regionLayers.value=id;
    output.textContent='線画領域を作品に保存しました。';
  });
  const useSaved=button('保存した領域を使う',async()=>{
    const entry=api.regionLayers().find(item=>item.id===regionLayers.value);
    if(!entry)throw Error('保存した線画領域を選んでください。');
    saved=entry;reference.value=entry.data.reference==='active'?'layer':entry.data.reference;refreshReferences();
    referenceLayer.value=entry.data.sources[0]??'';
    for(const input of selectedRefs.querySelectorAll('input'))input.checked=entry.data.sources.some(id=>id===input.value);
    tolerance.value=String(entry.data.tolerance);gap.value=String(entry.data.gap);
    method.value='line';await analyze(undefined,false,entry.data,true);
  });
  function refreshHintList(){
    hintList.replaceChildren(...hints.map((hint,index)=>new Option(
      `指示 ${index+1} ${hint.color??'透明'}`,String(index)
    )));
  }
  const addHint=button('色指示を描く',()=>{
    if(!currentGraph||!confirmed||!saved)throw Error('先に線画領域を確定してください。');
    if(hints.length>=256)throw Error('色指示は256件までです。');
    method.value='line';
    const color=clearHint.checked?null:api.color(),width=value(trace);
    onCanvas('色を入れたい面をなぞってください。',async points=>{
      if(points.length>4096)throw Error('一つの指示が長すぎます。いくつかに分けてください。');
      hints=[...hints,{color,width,points}];candidate=null;pending=null;lastFill=null;
      refreshHintList();hintList.value=String(hints.length-1);paint();
      output.textContent='指示を追加しました。重なった面は後の指示を使います。';
    },false,color??'#ed51bf');
  });
  const changeHint=button('選んだ色指示の色を変更',()=>{
    const index=Number(hintList.value);
    if(!Number.isInteger(index)||index<0||index>=hints.length)throw Error('変更する色指示を選んでください。');
    const color=clearHint.checked?null:api.color();
    hints=hints.map((hint,i)=>i===index?{...hint,color}:hint);
    candidate=null;pending=null;refreshHintList();hintList.value=String(index);paint();
    output.textContent='色指示を変更しました。「色指示だけを保存」で作品に反映できます。';
  });
  const moveHint=button('選んだ色指示を移動',()=>{
    const index=Number(hintList.value),graph=currentGraph;
    if(!Number.isInteger(index)||index<0||index>=hints.length||!graph)throw Error('移動する色指示と線画領域を選んでください。');
    onCanvas('色指示を置きたい中心をタップしてください。',async points=>{
      const current=hints[index];
      if(!current||!points.length)return;
      const moved=moveColorHint(current,points[0]!,graph.width,graph.height);
      hints=hints.map((hint,i)=>i===index?moved:hint);
      candidate=null;pending=null;paint();
      output.textContent='色指示を移動しました。「色指示だけを保存」で作品に反映できます。';
    });
  });
  const dragHint=button('選んだ色指示をキャンバスで直接ドラッグ',()=>{
    const index=Number(hintList.value),graph=currentGraph,drawing=api.drawing();
    if(!graph||!drawing||!Number.isInteger(index)||index<0||index>=hints.length)
      throw Error('動かす色指示を選び、線画領域を解析してください。');
    stopGesture();gesture=drawing;
    const installHandle=()=>{
      const item=hints[index];
      if(!item||gesture!==drawing||graph!==currentGraph)return;
      const center=colorHintCenter(item);
      drawing.setCanvasEditGesture({
        path:false,width:2,color:'#43bfea',complete:()=>{},
        pointEdit:{points:[center],commit:(_index,next)=>{
          if(gesture!==drawing||graph!==currentGraph||!hints[index]){
            stopGesture();return;
          }
          hints=hints.map((hint,i)=>i===index?
            moveColorHint(hint,next,graph.width,graph.height):hint);
          candidate=null;pending=null;lastFill=null;
          paint();installHandle();
          output.textContent='色指示を動かしました。「色指示だけを保存」で作品に反映できます。';
        }}
      });
    };
    installHandle();
    output.textContent='キャンバス上の青い丸をドラッグして移動してください。終了は「キャンバス操作をやめる」です。';
  });
  const removeHint=button('選んだ色指示を取り消す',()=>{
    hints=hints.filter((_hint,index)=>index!==Number(hintList.value));
    candidate=null;pending=null;refreshHintList();paint();
    output.textContent='選んだ色指示を取り消しました。既存の彩色は残っています。';
  });
  const previewHints=button('色指示で塗る候補を作る',async()=>{
    if(!currentGraph||!saved||!confirmed||!hints.length)throw Error('確定した線画領域に色指示を描いてください。');
    if(destination.value!=='active'&&hints.every(hint=>hint.color===null))
      throw Error('透明にする指示だけの場合は、既存の彩色レイヤーを選んでください。');
    const source=await read(true,saved.data);
    method.value='line';erase.checked=false;lastFill=null;
    candidate={source,asSelection:false,points:[],excluded:[],included:[],savedGraph:currentGraph,hints};
    await refreshCandidate();
  });
  const persistHints=button('色指示だけを保存',async()=>{
    const target=saved;
    if(!target||!api.regionLayers().some(item=>item.id===target.id&&item.data===target.data))
      throw Error('保存した線画領域を選び直してください。');
    const id=await api.saveRegion({...target.data,hints},target.id);
    saved=api.regionLayers().find(entry=>entry.id===id);
    candidate=null;pending=null;
    output.textContent='色指示を保存しました。';
    paint();
  });
  const makeManualCandidate=async(points:readonly Point[],remove:boolean,preserveInk=false,recordDecision=false)=>{
    if(!currentGraph||!capture||manualDraft)throw Error('線画を解析し、今の手直しを適用するか取り消してください。');
    if(saved&&!api.regionLayers().some(entry=>entry.id===saved?.id&&entry.data===saved.data))
      throw Error('保存した線画領域を開き直してください。');
    const frozen=saved&&capture.revision===saved.data.sourceRevision?saved.data:undefined;
    await analyze(points,remove,frozen,false,preserveInk,recordDecision);
    output.textContent='境界を手直ししました。前の状態と比較して、確定するか取り消してください。';
  };
  const extendWall=button('境界線を足す',()=>onCanvas('接続や分割したい場所をなぞってください。',points=>makeManualCandidate(points,false)));
  const cutWall=button('境界線を切る',()=>onCanvas('消したい境界線をなぞってください。',points=>makeManualCandidate(points,true)));
  const mergeRegions=button('選んだ二つの領域をつなぐ候補',async()=>{
    if(!currentGraph)throw Error('線画を解析してください。');
    const result=await runFill({type:'boundary',graph:currentGraph,first:inspectedRegion,second:Number(mergeTarget.value),
      ...(inspectPoint?{near:inspectPoint}:{})});
    if(!result.boundary)throw Error('つなぐ境界を見つけられませんでした。');
    await makeManualCandidate(result.boundary,true);
  });
  issue.onchange=()=>{
    const [kind,index]=issue.value.split(':'),id=Number(index);
    if(kind==='gap'&&currentGraph){localGaps=null;excludedGap=id-1;focusGap(1);}
    if(kind==='area'&&currentGraph)inspect(currentGraph,id);
    sync();
  };
  const excludeIssue=button('この領域の除外を切り替える',()=>{
    const graph=currentGraph,id=Number(issue.value.split(':')[1]);
    if(!graph||id<1||id>graph.count)throw Error('問題一覧から対象の領域を選んでください。');
    if(excludedAreas.some(point=>regionAt(graph,point)===id))
      excludedAreas=excludedAreas.filter(point=>regionAt(graph,point)!==id);
    else{
      if(excludedAreas.length>=512)throw Error('除外は512件までです。');
      const pixel=graph.anchors[id]!;
      excludedAreas=[...excludedAreas,{x:pixel%graph.width,y:Math.floor(pixel/graph.width)}];
    }
    candidate=null;pending=null;
    confirmed=false;issueList(graph);issue.value='area:'+id;paint();
    output.textContent='領域の扱いを変更しました。「線画領域を確定・保存」で反映できます。';
  });
  const useOrdinary=button('見えている絵を参照して通常の色で塗る',()=>{
    method.value='color';reference.value='merged';candidate=null;pending=null;lastFill=null;refreshReferences();paint();
    output.textContent='色の近い部分を塗る方式に切り替えました。キャンバスで塗る場所を選んでください。';
  });
  const cancelGraph=button('手直し・解析候補を取り消す',async()=>{
    if(saved){
      tolerance.value=String(saved.data.tolerance);gap.value=String(saved.data.gap);
      await analyze(undefined,false,saved.data,true);
    }else{
      if(capture)manuals.delete(capture.key);
      forgetAnalysis();
    }
    output.textContent='候補を取り消しました。保存した線画と彩色は保持しています。';
  });
  function focusGap(direction:number){
    const candidates=gapCandidates(),count=candidates.length;
    if(!count)return;
    excludedGap=(excludedGap+direction+count)%count;view.value='walls';paint();
    const kind=candidates[excludedGap]?.kind;
    const label=kind==='tips'?'線の端どうし':kind==='edge'?'線の端と途中':kind==='junction'?'交差付近':kind==='near'?'近い境界':'短い隙間';
    const review=candidates[excludedGap]?.review??'automatic';
    const reviewLabel=review==='automatic'?'自動補完済み':review==='likely'?'未補完・接続候補':'未補完・要確認（自動ではつなぎません）';
    output.textContent='隙間候補 '+(excludedGap+1)+'/'+count+'、'+reviewLabel+'、'+label+'。ピンクの線を確認してください。';
  }
  const nextGap=button('次の隙間候補',()=>focusGap(1));
  const previousGap=button('前の隙間候補',()=>focusGap(excludedGap<0?0:-1));
  const inspectGap=()=>onCanvas('隙間の近くをタップしてください。',async (points,_prepared,current)=>{
    if(!currentGraph||!capture||manualDraft)throw Error('線画を解析し、手直し中の候補を確定するか取り消してください。');
    const graph=currentGraph,source=capture,documentId=api.documentId(),gapValue=value(gap),toleranceValue=value(tolerance);
    const patch=cropGapNeighborhood(graph,points[0]!,gapValue||8,manuals.get(source.key)??[]);
    const result=await runFill({type:'local-gaps',graph:patch.graph,point:patch.point,reach:patch.reach,manual:patch.manual});
    if(!current()||graph!==currentGraph||source!==capture||documentId!==api.documentId()||gapValue!==value(gap)||toleranceValue!==value(tolerance)||!source.referenceValid()&&!saved)return;
    const restore=(p:Point)=>({x:p.x+patch.x,y:p.y+patch.y});
    localGaps=(result.gaps??[]).map(g=>({...g,...(g.path?{path:g.path.map(restore)}:{}),from:restore(g.from),to:restore(g.to)}));excludedGap=-1;
    if(localGaps.length)focusGap(1);
    else{paint();output.textContent='周囲に候補がありません。必要なら境界線を手で足せます。';}
  });
  const locateGap=button('キャンバスで隙間を調べる',inspectGap);
  const acceptGap=button('この接続を採用',async()=>{
    const item=gapCandidates()[excludedGap];
    if(item)await makeManualCandidate([item.from,...(item.path??[]),item.to],false,false,true);
  });
  const rejectGap=button('この接続を取り消す',async()=>{
    const item=gapCandidates()[excludedGap];
    if(item){
      if(item.path){await makeManualCandidate([...item.path],true,true,true);return;}
      const dx=item.to.x-item.from.x,dy=item.to.y-item.from.y,steps=Math.max(Math.abs(dx),Math.abs(dy));
      const from={x:Math.round(item.from.x+dx/steps),y:Math.round(item.from.y+dy/steps)};
      const to={x:Math.round(item.to.x-dx/steps),y:Math.round(item.to.y-dy/steps)};
      await makeManualCandidate([from,to],true,true,true);
    }
  });
  const stopCanvasAction=button('キャンバス操作をやめる',()=>{stopGesture();output.textContent='操作を取り消しました。';});
  omittedLayer.onchange=sync;
  edge.addEventListener('change',sync);
  condition.addEventListener('change',sync);
  reference.onchange=()=>{forgetAnalysis();refreshReferences();rememberRefs();sync();};
  referenceLayer.onchange=()=>{forgetAnalysis();rememberRefs();sync();};
  method.onchange=()=>{
    if(method.value==='auto'||method.value==='color')try{localStorage.setItem(preference,method.value);}catch{}
    stopGesture();candidate=null;lastFill=null;pending=null;paint();sync();if(!running&&!directRunning&&!usesRegions())armFill();};
  destination.onchange=()=>{candidate=null;lastFill=null;pending=null;paint();sync();};
  compare.onchange=()=>{inspectedRegion=0;mergeTarget.replaceChildren();inspectId.max=String(Math.max(1,(compare.checked?previous:currentGraph)?.count??1));paint();sync();};
  showBefore.onchange=paint;showHints.onchange=paint;view.onchange=paint;compare.disabled=true;
  condition.addEventListener('change',()=>{
    matchColor.parentElement!.hidden=condition.value!=='color';
    if(condition.value==='color'&&/^#[0-9a-f]{6}$/i.test(api.color()))matchColor.value=api.color();
  });
  const updatePreview=()=>{
    if(directRunning||!candidate)return;
    void refreshCandidate().catch(error=>{
      if(!(error instanceof Error&&error.name==='AbortError'))
        output.textContent=error instanceof Error?error.message:String(error);
    }).finally(sync);
  };
  for(const control of [opacity,edge,edgeShape,diagnostic,smooth,trace,condition,closedOnly,erase,contiguous,matchColor,alphaTolerance]){
    control.addEventListener('change',updatePreview);
  }
  closure.onchange=()=>{
    if(closure.value==='manual'&&!value(gap))gap.value='8';
    sync();
    if(candidate)updatePreview();
    else if(!running&&!directRunning)armFill();
  };
  for(const control of [gap,tolerance])control.addEventListener('change',()=>{
    if(candidate?.adjustment){updatePreview();return;}
    if(usesRegions()){
      if(currentGraph){confirmed=false;candidate=null;pending=null;localGaps=null;excludedGap=-1;output.textContent='条件を変えたため、線画をもう一度解析して確定してください。';paint();sync();}
    }else if(candidate)updatePreview();
  });
  function inspect(graph:RegionGraph,id:number){
    if(id<1||id>graph.count)return;
    inspectedRegion=id;inspectId.value=String(id);paint();
    const neighbors=Array.from(graph.neighbors.subarray(graph.neighborOffsets[id],graph.neighborOffsets[id+1]));
    const kind=graph.external[id]?'外側につながる領域':graph.depth[id]!>=2?'閉領域に囲まれた穴':'閉じた領域';
    const labels=neighbors.map(item=>item===0?'キャンバスの外':String(item));
    mergeTarget.replaceChildren(new Option('選択してください',''),...neighbors.filter(item=>item!==0).map(item=>
      new Option(item+(graph.external[item]?'（外側へ通じる）':''),String(item))));
    sync();
    output.textContent='領域 '+id+' は'+kind+'です。隣り合う領域 '+(labels.join('、')||'なし')+'。';
  }
  mergeTarget.onchange=sync;
  inspectId.onchange=()=>{
    inspectPoint=undefined;
    const graph=compare.checked?previous:currentGraph;
    if(graph)inspect(graph,value(inspectId));
  };
  preview.onclick=event=>{
    const inspectedGraph=candidate?.workingGraph??(compare.checked&&previous&&!pending?previous:currentGraph);
    const frozen=candidate?.source??capture;
    if(!frozen)return;
    const rect=preview.getBoundingClientRect(),x=Math.floor((event.clientX-rect.left)*frozen.width/rect.width),y=Math.floor((event.clientY-rect.top)*frozen.height/rect.height);
    if(x<0||x>=frozen.width||y<0||y>=frozen.height)return;
    detailPosition={x,y};paintDetail();
    if(!inspectedGraph)return;
    const region=inspectedGraph.labels[y*frozen.width+x]!;
    if(region&&candidate&&!candidate.hints&&usesRegions()){
      const c=candidate;
      if(c.excluded.includes(region))c.excluded=c.excluded.filter(id=>id!==region);
      else if(pending?.mask?.alpha[y*frozen.width+x])c.excluded.push(region);
      else if(method.value==='line')c.included=[...c.included,region];
      void work(refreshCandidate);
    }else if(region){inspectPoint={x,y};inspect(inspectedGraph,region);}
    else output.textContent='線画境界です。';
  };
  // Keep common fill actions visible, with advanced line-art tools in one panel.
  const advanced=document.createElement('details');
  const advancedTitle=document.createElement('summary');
  advancedTitle.textContent='線画の解析・修正';
  const advancedOptions=document.createElement('div');advancedOptions.className='c06-clipboard-grid';
  for(const input of [regionLayers,view,inspectId,mergeTarget,issue,edgeShape,diagnostic,trace,showHints,
    clearHint,hintList,closedOnly,compare,showBefore]){
    const parent=input.parentElement;
    if(parent)advancedOptions.append(parent);
  }
  const advancedActions=document.createElement('div');advancedActions.className='c06-clipboard-grid';
  const confirmation=document.createElement('div');confirmation.className='tool-confirmation-actions';
  for(const control of [applyPaint,confirmGraph,excludeIssue,adjustPaint,previousGap,nextGap,acceptGap,rejectGap,vectorCompare,
    addHint,previewHints,removeHint,persistHints,mergeRegions,cancelGraph,compare]){
    explainAccess(control,()=>{
      if(running||directRunning)return {message:'塗りを計算しています'};
      if(control===applyPaint)return {message:'塗り候補を確認してから適用してください'};
      if(control===compare)return {message:'比較する前回の解析がありません'};
      if(control===adjustPaint)return {message:'塗りの後に編集されています。直前の塗りだけ調整できます'};
      if(control===vectorCompare)return {message:'参照元にベクター線を選んでください'};
      if(control===confirmGraph&&confirmed)return {message:'線画領域は確定済みです'};
      if(control===removeHint||control===previewHints&&!hints.length)return {message:'先に色指示を描いてください'};
      if(control===persistHints||control===addHint&&graphUsable())return {message:'線画領域を確定して保存してください'};
      if(control===mergeRegions)return {message:'比較を終了し、つなぐ2つの領域を選んでください'};
      if(control===excludeIssue)return {message:'外側につながる領域を選んでください'};
      if(control===acceptGap||control===rejectGap||control===previousGap||control===nextGap)return {message:'線画の解析後に補完候補を選んでください'};
      return {message:'線画を解析して塗る領域を確認してください'};
    });
  }
  confirmation.append(dropPaint,applyPaint);
  const basic=new Set<HTMLButtonElement>([startFill,continuousFill,selectRegion,adjustPaint,stopCalculation,stopCanvasAction]);
  for(const control of Array.from(actions.querySelectorAll('button'))){
    if(!basic.has(control))advancedActions.append(control);
  }
  const sources=document.createElement('fieldset');sources.className='fill-field-group';
  const sourcesTitle=document.createElement('legend');sourcesTitle.textContent='参照と塗り先';
  sources.append(sourcesTitle,reference.parentElement!,referenceLayer.parentElement!,selectedRefs,destination.parentElement!);
  const behavior=document.createElement('fieldset');behavior.className='fill-field-group';
  const behaviorTitle=document.createElement('legend');behaviorTitle.textContent='境界の基準';
  behavior.append(behaviorTitle,switcher,extract,closure.parentElement!,gap.parentElement!,tolerance.parentElement!,alphaTolerance.parentElement!,contiguous.parentElement!,edge.parentElement!);
  advancedOptions.prepend(...Array.from(options.children));
  options.prepend(behavior,sources);
  const hintTools=document.createElement('details');
  hintTools.innerHTML='<summary>色指示で塗る</summary>';
  hintTools.append(clearHint.parentElement!,addHint,showHints.parentElement!,hintList.parentElement!,changeHint,moveHint,dragHint,removeHint,previewHints,persistHints);
  const lineTools=document.createElement('div');lineTools.className='c06-clipboard-grid region-analysis';
  lineTools.append(analyzeButton,regionLayers.parentElement!,useSaved,view.parentElement!,compare.parentElement!,vectorCompare,
    locateGap,previousGap,nextGap,acceptGap,rejectGap,issue.parentElement!,excludeIssue,extendWall,cutWall,
    inspectId.parentElement!,mergeTarget.parentElement!,mergeRegions,cancelGraph,confirmGraph);
  const extra=document.createElement('details');extra.innerHTML='<summary>塗りの細かい設定</summary>';
  extra.append(advancedOptions,advancedActions);
  sources.append(omittedLayer.parentElement!,omitOne);
  advanced.append(advancedTitle,lineTools,hintTools,extra);
  panel.ontoggle=()=>{if(panel.open){refreshReferences();refreshRegionList();sync();}else stopGesture();};
  const results=document.createElement('section');results.className='tool-comparison-results';
  const resultsTitle=document.createElement('h4');resultsTitle.textContent='塗る前と候補を見比べる';
  results.setAttribute('aria-label',resultsTitle.textContent);
  results.append(resultsTitle,preview,detailPreview,gapZoom);
  panel.append(summary,options,actions,confirmation,targets,analysisState,results,output);host.append(panel);
  const swatch=document.createElement('button');
  swatch.type='button';swatch.title=swatch.ariaLabel='塗る色を変更';
  swatch.style.cssText='flex:0 0 40px;max-width:40px;min-width:40px;width:40px;height:40px;min-height:40px;border:1px solid #8888;border-radius:50%;background:var(--current-paint-color,#333)';
  swatch.onclick=()=>(document.getElementById('studioColor')??document.getElementById('colorPage'))?.click();
  const more=toolDetails(panel,'線画の解析・塗りの詳細',advanced);
  advanced.open=true;advancedTitle.hidden=true;
  startFill.textContent='塗る';stopCanvasAction.textContent='終了';
  more.bar.prepend(swatch,retryShape,startFill,stopCanvasAction);
  sync();
  function reinterpret(next:FillIntent){
    if(running||candidate&&!directRunning&&!candidate.adjustment){output.textContent='先に候補を確定するか取り消してください。';return;}
    intent=next;
    if(method.value!=='auto'&&method.value!=='color')method.value='auto';
    if(!directRunning&&candidate?.adjustment){
      candidate={...candidate,intent:next};delete candidate.captured;
      void work(refreshCandidate);return;
    }
    if(!directRunning)armFill();
    sync();
  }
  function takeArea(mode:AreaCombine='replace'){
    if(candidate||running||directRunning)throw Error('先に塗りの候補を適用してください。');
    if(!painted?.source.canAdjust())throw Error('塗りを確定した直後に使えます。');
    const area=painted.mask();
    if(!area.alpha.some(Boolean))throw Error('塗った面がありません。');
    const combined=mode==='replace'?area:combineSelection(painted.source.selection,area,mode);
    if(!combined)throw Error('組み合わせた範囲が空です。');
    painted.source.select(combined);painted=null;
  }
  function repair(){
    void work(async()=>{
      stopGesture();
      more.show(true);
      if(!currentGraph||!capture?.referenceValid())await analyze();
      if(!currentGraph||!panel.open)return;
      if(manualDraft){output.textContent='境界の候補を確定するか取り消してください。';return;}
      inspectGap();
      sync();(nextGap.hidden?locateGap:nextGap).scrollIntoView({block:'center'});
    });
  }
  // Only called once a different work has been activated (or the old one
  // removed). Do not drop the user's last fill when merely leaving this tool.
  function releaseDocument(){
    clearTimeout(idleTimer);warmEpoch++;
    analysisAbort?.abort();painted=null;clearRetry();
    if(capture||previousCapture||candidate||pending||lastFill||saved||currentGraph||previous)forgetAnalysis();
  }
  return {afterStroke,repair,reinterpret,takeArea,releaseDocument,
    canUseArea:()=>!!painted&&!candidate&&!directRunning&&!running&&painted.source.canAdjust(),
    opacity:()=>value(opacity)/100,setOpacity:(v:number)=>{opacity.value=String(Math.round(v*100));opacity.dispatchEvent(new Event('change',{bubbles:true}));},intent:()=>method.value==='auto'||method.value==='color'?intent:null,
    apply:()=>work(applyCandidate),cancel:()=>{stopGesture();previewAbort?.abort();candidateGeneration++;candidate=null;pending=null;
      if(directRunning)dropQueuedFills('塗りを中止しました。');paint();sync();armFill();},
    context:()=>context,focusReference:()=>{panel.open=true;more.show(false);reference.focus();},refresh:()=>{if(panel.open)sync();},open:()=>{
      try{if(!localStorage.getItem(preference)&&!candidate&&!usesRegions())method.value=api.imageKind()==='color'?'color':'auto';}catch{}
      panel.open=true;sync();
      // Arming only installs handlers. No asynchronous edit is running
      // here, so don't disable and re-enable the entire panel around it.
      if(!running)try{armFill();}catch(error){liveText(output,error instanceof Error?error.message:String(error));}
    },stop:()=>{clearRetry();stopGesture();previewAbort?.abort();candidateGeneration++;candidate=null;pending=null;}};
}
