import {liveText as textOnly} from '../ui/liveText';
import {explainAccess} from '../ui/accessReasons';
import {toolDetails} from '../ui/toolDetails';
import type {AffineDetails} from './affineDetails';
import type {TransformStage} from './previewStage';
import {dragPreview} from './dragPreview';
import {warmMotion} from './motionMesh';
import {stretchEdge,trapezoidCorners,dragCorner} from './quickGeometry';
import {directTouch} from './directTouch';
import {editSession} from '../ui/editSession';
import {toolConfirmation} from '../ui/toolConfirmation';
import {CanonicalBuilder,type FoundationPreset,type Sample} from '@illustro/brush-rt';
import {replayBrushPasses} from '../selection/brush';
import type {DeformationBrushPass,LiquifyStroke,TransformBounds,TransformMesh,TransformPoint,TransformQuad} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import type {MaskData} from '../selection/mask';
import {cornerMode,initialTransform,inverseTransform,meshMode,type Transform} from './geometry';
import {createTransformPreviewRunner} from './run';
import {applyMotionMask} from './motionCoverage';
import {progressiveTransformPreviewSize} from './previewQuality';
import {originalPreviewSize} from './originalPreview';
import {pixelGridWarning,recommendInterpolation,type ArtworkKind} from './interpolationAdvice';
import {snapLayout,type SnapTargets} from './layout';
import {makeLiquifyStroke} from './liquify';
import {cornersTowardVanishingPoint,rectCorners} from './quadrilateral';
import {addCagePoint,cageMesh,changeGrid,gridMesh,meshEdges} from './mesh';

export type TransformSource={
  width:number;height:number;name:string;copy?:boolean;outline?:MaskData;pixels:Uint8Array;selection:MaskData|null;
  drawing:BrushSurface;valid:()=>boolean;bounds:TransformBounds;initial?:Transform;maskLink?:boolean;
  lease?:import('./sourceLease').SourceLease;
  transferBlocks?:boolean;continuousAffine?:boolean;lineCenters?:()=>Promise<Uint32Array>;
  motionMask?:import('@illustro/core').LayerMask|null|undefined;
  prepareLinkedMask?:(settings:Transform)=>Promise<NonNullable<AffineDetails['linkedMask']>>;
  underlay?:(image:Uint8ClampedArray,w:number,h:number)=>void;
  objectSnap:SnapTargets;guides:SnapTargets|null;originalAlphaLocked?:boolean;
  postPaint?:readonly DeformationBrushPass[];
  stage?:TransformStage;
  compositePreview?:(settings:Transform,original:Uint8Array,signal:AbortSignal)=>Promise<ImageData>;
  apply:(settings:Transform,pixels:import('./run').TransformResult,editedOriginal?:Uint8Array,details?:AffineDetails)=>Promise<void>;
};
export type Target='layer'|'selected'|'boundary';

export function installTransformPanel(host:HTMLElement,capture:(target:Target,fromVisible:boolean,stillNeeded:()=>boolean)=>Promise<TransformSource>,bake:()=>Promise<void>,addAbove:()=>Promise<void>,changeEnabled:(remove:boolean)=>Promise<string>){
  const panel=document.createElement('details');panel.className='c06-clipboard-panel';panel.dataset.editPanel='transform';panel.dataset.toolPanel='transform';
  const summary=document.createElement('summary');summary.textContent='変形';
  const subject=document.createElement('strong');subject.className='transform-subject';
  const target=document.createElement('select');target.setAttribute('aria-label','変形する対象');
  target.add(new Option('レイヤー全体','layer'));target.add(new Option('選択した絵','selected'));target.add(new Option('選択の枠だけ','boundary'));
  const status=document.createElement('output');status.setAttribute('role','status');
  const precise=document.createElement('details'),heading=document.createElement('summary');
  heading.textContent='数値・補間';precise.append(heading);precise.className='fine-controls';
  const controls=document.createElement('div');controls.className='c06-clipboard-grid';
  const tools=document.createElement('div');tools.className='c06-clipboard-grid';
  const cornerFields=document.createElement('fieldset');cornerFields.hidden=true;
  const cornerLegend=document.createElement('legend');cornerLegend.textContent='四隅の位置（px）';cornerFields.append(cornerLegend);
  const pointsGrid=document.createElement('div');pointsGrid.className='c06-clipboard-grid';cornerFields.append(pointsGrid);
  const meshFields=document.createElement('fieldset');meshFields.hidden=true;meshFields.disabled=true;
  const meshLegend=document.createElement('legend');meshLegend.textContent='網と囲いの制御点';meshFields.append(meshLegend);
  const meshTools=document.createElement('div');meshTools.className='c06-clipboard-grid';meshFields.append(meshTools);
  const preview=document.createElement('canvas');preview.hidden=true;preview.style.cssText='max-width:100%;border:1px solid currentColor';
  const comparison=document.createElement('label'),compare=document.createElement('input');
  compare.type='checkbox';comparison.append(compare,' 変形前を見る');comparison.hidden=true;
  const originalCanvas=document.createElement('canvas');
  originalCanvas.hidden=true;originalCanvas.style.cssText='max-width:100%;touch-action:none;border:1px solid currentColor';
  originalCanvas.setAttribute('aria-label','変形前の絵に描くキャンバス');
  let originalDraft:Uint8Array|undefined,editingOriginal=false;
  const originalUndo:Uint8Array[]=[],originalRedo:Uint8Array[]=[];
  // A source-image undo step may be tens of MB; enforce both step and memory budgets.
  function saveOriginalStep(stack:Uint8Array[],pixels:Uint8Array){
    stack.push(pixels);
    let bytes=stack.reduce((total,item)=>total+item.byteLength,0);
    while(stack.length>1&&(stack.length>12||bytes>96*1024*1024))
      bytes-=stack.shift()!.byteLength;
  }
  let originalPointer:number|null=null,originalInput:Sample[]=[];
  let source:TransformSource|null=null,settings=initialTransform,undo:Transform[]=[],redo:Transform[]=[],previewId=0,busy=false;
  let releaseGesture:(()=>void)|undefined;
  let ownedGesture:BrushSurface|null=null,editingHandles=false,placingPoints=false,previewAbort:AbortController|null=null;
  let highQualityPreviewTimer:number|null=null;
  let previewRunner:ReturnType<typeof createTransformPreviewRunner>|null=null;
  let originalPreviewEpoch=0,originalPreviewRunning=false;
  let originalPreviewInput:readonly Sample[]|null=null,originalPreviewPreset:FoundationPreset|null=null,originalPreviewSeed:[number,number]|null=null;
  let originalCommitRunning=false;
  const originalCommitQueue:Array<{source:TransformSource;samples:readonly Sample[];preset:FoundationPreset;seed:[number,number]}>=[];
  const inputs=new Map<keyof Omit<Transform,'quadrilateral'|'mesh'|'liquify'>,HTMLSelectElement|HTMLInputElement>();
  const keepRatio=document.createElement('input');keepRatio.type='checkbox';keepRatio.checked=true;
  const ratioLabel=document.createElement('label');ratioLabel.append(keepRatio,' 縦横比を保つ');controls.append(ratioLabel);
  let quickPerspective=false;
  let quickBase:Transform|null=null;
  const quick=document.createElement('div');
  quick.id='transformQuick';quick.role='group';quick.ariaLabel='変形方法';
  const outlines={normal:'M4 5L22 5L22 19L4 19Z',stretch:'M1 7L25 7L25 17L1 17Z',trapezoid:'M11 9L21 5L21 19L5 19Z'};
  for(const [mode,label] of [['normal','移動・拡縮'],['stretch','引き伸ばし'],['trapezoid','台形変形']] as const){
    const item=button(label,async()=>{
      if(!source||busy||editingOriginal||item.ariaPressed==='true')return;
      // Switching away from a real perspective edit must keep the warped
      // artwork. A mode picked without dragging still has its exact quickBase.
      if(mode!=='trapezoid'&&!quickBase&&settings.mode==='projective'){
        const request=session;
        if(draft.dirty())await draft.finish();
        if(request!==session||!panel.open)return;
        if(source)reset('');
        keepRatio.checked=mode==='normal';
        await begin(true);
        return;
      }
      quickPerspective=mode==='trapezoid';
      if(!quickPerspective)keepRatio.checked=mode==='normal';
      if(quickBase){settings=quickBase;quickBase=null;}
      const method=quickPerspective?'projective':'affine';
      if(settings.mode!==method){
        if(settings.mode==='affine'&&method==='projective'){
          // A mode choice alone must neither alter the image nor create Undo.
          quickBase=settings;
          const corners=affineHandles(settings,source.bounds).corners;
          settings={...settings,mode:method,quadrilateral:{bounds:source.bounds,corners}};
        }else change({...settings,mode:method});
      }
      editingHandles=true;sync();refreshHandles();
    });
    item.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 26 24" aria-hidden="true"><path d="M7 5H19V19H7Z" fill="none" stroke="currentColor" stroke-dasharray="2 2" opacity=".4"/><path d="'+outlines[mode]+'" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>');
    item.dataset.transformMode=mode;quick.append(item);
  }
  keepRatio.onchange=()=>{sync();refreshHandles();};
  const snapFields=document.createElement('fieldset'),snapLegend=document.createElement('legend');
  snapLegend.textContent='吸着';snapFields.append(snapLegend);
  const checkbox=(text:string,checked:boolean)=>{
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';input.checked=checked;label.append(input,' '+text);snapFields.append(label);
    return input;
  };
  const snapPixels=checkbox('画素',false),snapEdges=checkbox('キャンバスの端・中央',true),snapShape=checkbox('45°・元の大きさ・縦横比',true);
  const snapObjects=checkbox('複数選択した他のレイヤー',false),snapGuides=checkbox('定規の基準位置',false);
  const snapRange=document.createElement('input');snapRange.type='number';snapRange.min='0';snapRange.max='64';snapRange.value='8';
  const rangeLabel=document.createElement('label');rangeLabel.append('吸着する距離（px）',snapRange);snapFields.append(rangeLabel);
  const snapStatus=document.createElement('output');snapStatus.setAttribute('role','status');snapFields.append(snapStatus);
  let skipSnap=false,marks:ReturnType<typeof snapLayout>|null=null;
  snapFields.append(button('次の操作だけ吸着を解除',()=>{
    skipSnap=true;snapStatus.textContent='次の位置指定だけ吸着を解除します。';
  }));
  function snapPoint(point:TransformPoint,bounds:TransformBounds|null,zoom=1,describe=true){
    const current=source;
    if(!current)return point;
    marks=null;
    if(skipSnap){skipSnap=false;snapStatus.textContent='この操作は吸着を解除しました。';return point;}
    const canvas=(axis:'x'|'y')=>(axis==='x'?[0,current.width/2,current.width]:[0,current.height/2,current.height])
      .map((value,index)=>({value,name:index===1?'キャンバスの中央':'キャンバスの端'}));
    const lists=(axis:'x'|'y')=>[
      ...(snapEdges.checked?canvas(axis):[]),
      ...(snapObjects.checked?current.objectSnap[axis]:[]),
      ...(snapGuides.checked?(current.guides?.[axis]??[]):[])
    ];
    marks=snapLayout(point,bounds,{x:lists('x'),y:lists('y')},Math.max(0,Math.min(64,snapRange.valueAsNumber||0))/zoom,snapPixels.checked);
    const show=(axis:'x'|'y')=>{
      const result=marks?.[axis];
      return result?.label?(axis==='x'?'横 ':'縦 ')+result.label+' '+Math.abs(result.delta).toFixed(1)+' px':'';
    };
    if(describe)textOnly(snapStatus,[show('x'),show('y')].filter(Boolean).join(' ／ ')||'吸着先なし');
    return {x:marks.x.value,y:marks.y.value};
  }


  function button(label:string,handler:()=>void|Promise<void>){
    const button=document.createElement('button');button.type='button';button.textContent=label;
    button.onclick=async()=>{try{await handler();}catch(error){status.textContent=error instanceof Error?error.message:String(error);}};
    return button;
  }
  function field(key:keyof Omit<Transform,'quadrilateral'|'mesh'|'liquify'>,label:string,control:HTMLInputElement|HTMLSelectElement){
    const wrapper=document.createElement('label');wrapper.append(label,control);(key==='mode'?controls:precise).append(wrapper);
    inputs.set(key,control);
    if(control instanceof HTMLInputElement)control.oninput=()=>{
      if(!source||busy||!control.validity.valid||!Number.isFinite(control.valueAsNumber))return;
      const value=control.valueAsNumber;
      const next={...settings,[key]:value};
      if(keepRatio.checked&&key==='sx'&&settings.sx!==0)next.sy=settings.sy*value/settings.sx;
      if(keepRatio.checked&&key==='sy'&&settings.sy!==0)next.sx=settings.sx*value/settings.sy;
      void refreshPreview(next);
    };
    control.onchange=()=>{
      const value=control instanceof HTMLInputElement?control.valueAsNumber:control.value;
      if(key==='mode'){quickPerspective=false;quickBase=null;}
      if(typeof value==='number'&&!Number.isFinite(value)){sync();return;}
      if(keepRatio.checked&&key==='sx'&&typeof value==='number'&&settings.sx!==0)
        change({...settings,sx:value,sy:settings.sy*value/settings.sx});
      else if(keepRatio.checked&&key==='sy'&&typeof value==='number'&&settings.sy!==0)
        change({...settings,sy:value,sx:settings.sx*value/settings.sy});
      else change({...settings,[key]:value});
    };
  }
  function options<K extends 'mode'|'interpolation'>(key:K,label:string,items:readonly [Transform[K],string][]){
    const select=document.createElement('select');
    for(const [value,name] of items)select.add(new Option(name,value));
    field(key,label,select);
  }
  function number(key:keyof Omit<Transform,'quadrilateral'|'mesh'|'liquify'>,label:string,min:number,max:number,step=1){
    const input=document.createElement('input');
    input.type='number';input.min=String(min);input.max=String(max);input.step=String(step);
    field(key,label,input);
  }
  options('mode','変形の方法',[
    ['affine','移動・拡大縮小・回転'],['free','自由変形・四隅'],['projective','遠近・四隅'],
    ['skew','傾斜・辺をずらす'],['perspective','遠近・強さで指定'],['mesh-grid','網で曲げる'],['cage','囲いで曲げる'],['mesh','中央を曲げる'],
    ['liquify','ゆがみブラシ']
  ]);
  inputs.get('mode')!.dataset.transformModes='';
  options('interpolation','変形後の画素',[['bilinear','なめらか'],['nearest','ドット絵向け'],['area','縮小向け']]);
  const artworkKind=document.createElement('select');
  for(const [value,title] of [
    ['illustration','一般的なイラスト'],['line-art','線画'],['pixel-art','ドット絵'],['photo','写真']
  ] as const)artworkKind.add(new Option(title,value));
  const artworkKindLabel=document.createElement('label');artworkKindLabel.append('用途から選ぶ',artworkKind);
  const interpolationAdvice=document.createElement('output');interpolationAdvice.setAttribute('aria-live','polite');
  const acceptAdvice=button('おすすめを選ぶ',()=>{
    const recommended=recommendInterpolation(artworkKind.value as ArtworkKind,settings);
    if(!source||busy)return;
    if(settings.interpolation===recommended.value){
      status.textContent='現在の画素の方法が、おすすめと同じです。';return;
    }
    change({...settings,interpolation:recommended.value});
  });
  precise.append(artworkKindLabel,interpolationAdvice);controls.append(precise);
  artworkKind.prepend(new Option('手動',''));artworkKind.value='';
  artworkKind.onchange=()=>{if(artworkKind.value)acceptAdvice.click();showInterpolationAdvice();};
  inputs.get('interpolation')?.addEventListener('change',()=>{artworkKind.value='';showInterpolationAdvice();});
  function showInterpolationAdvice(){
    if(!artworkKind.value){interpolationAdvice.textContent='';return;}
    const recommended=recommendInterpolation(artworkKind.value as ArtworkKind,settings);
    const warning=artworkKind.value==='pixel-art'||settings.interpolation==='nearest'?pixelGridWarning(settings):null;
    interpolationAdvice.textContent='おすすめ：'+recommended.label+'。'+recommended.reason+
      (warning?' '+warning:'');
  }
  showInterpolationAdvice();
  number('dx','横の移動（px）',-8192,8192,.5);number('dy','縦の移動（px）',-8192,8192,.5);
  number('sx','横の倍率',-16,16,.01);number('sy','縦の倍率',-16,16,.01);
  number('angle','角度（°）',-360,360,.1);number('shear','傾き',-4,4,.01);
  number('perspective','遠近の強さ',-.79,.79,.01);
  number('warpX','曲げる方向・横（px）',-8192,8192,1);number('warpY','曲げる方向・縦（px）',-8192,8192,1);
  number('cx','中心 X（px）',0,8192,.5);number('cy','中心 Y（px）',0,8192,.5);
  number('radius','ゆがみの半径（px）',1,4096);number('strength','ゆがみの強さ',0,.85,.01);

  const pointInputs=['左上','右上','右下','左下'].flatMap((name,index)=>['x','y'].map(axis=>{
    const input=document.createElement('input');input.type='number';input.step='.5';
    const label=document.createElement('label');label.append(name+' '+axis.toUpperCase(),input);pointsGrid.append(label);
    input.onchange=()=>{
      const point=settings.quadrilateral?.corners[index];
      if(point&&Number.isFinite(input.valueAsNumber))moveCorner(index,{...point,[axis]:input.valueAsNumber});
      else sync();
    };
    return input;
  }));

  function moveCorner(index:number,point:TransformPoint){
    if(!settings.quadrilateral||!cornerMode(settings.mode))return;
    setCorners(dragCorner(settings.quadrilateral.corners,index,point,settings.mode==='skew'));
  }
  function setCorners(corners:TransformQuad){
    if(settings.quadrilateral)change({...settings,quadrilateral:{...settings.quadrilateral,corners}});
  }
  const usesHandles=(mode:Transform['mode'])=>mode==='affine'||cornerMode(mode)||meshMode(mode);
  let rotationSide=-1;
  function affineCorners(t:Transform,bounds:TransformBounds){
    const rad=t.angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
    const corners=rectCorners(bounds).map(p=>{
      const x=p.x-t.cx,y=p.y-t.cy,u=t.sx*x+t.shear*y,v=t.sy*y;
      return {x:t.cx+t.dx+u*cos-v*sin,y:t.cy+t.dy+u*sin+v*cos};
    }) as [TransformPoint,TransformPoint,TransformPoint,TransformPoint];
    return {corners,cos,sin};
  }
  function affineHandles(t:Transform,bounds:TransformBounds,preferred=rotationSide){
    const {corners,cos,sin}=affineCorners(t,bounds);
    const drawing=source?.drawing,view=drawing?.viewState;
    const zoom=view?.zoom??1;
    const gapX=Math.max(0,44/zoom-Math.abs(bounds.width*t.sx))/2;
    const gapY=Math.max(0,44/zoom-Math.abs(bounds.height*t.sy))/2;
    const padded=corners.map((p,i)=>{
      const x=(i===0||i===3?-1:1)*gapX*Math.sign(t.sx),y=(i<2?-1:1)*gapY*Math.sign(t.sy);
      return {x:p.x+x*cos-y*sin,y:p.y+x*sin+y*cos};
    });
    const radius=Math.abs(bounds.height*t.sy)*.5+gapY+38/zoom;
    const side=Math.abs(bounds.width*t.sx)*.5+gapX+38/zoom;
    const center={x:t.cx+t.dx,y:t.cy+t.dy};
    const candidates=[[0,-radius],[0,radius],[side,0],[-side,0]].map(([u,v])=>({
      x:center.x+u!*cos-v!*sin,y:center.y+u!*sin+v!*cos
    }));
    let rotation=candidates[0]!,best=-Infinity;
    // The camera already owns the current CSS extent. Reading the
    // viewport rect here can force layout after every snap/status write.
    if(drawing&&view){
      for(const point of candidates){
        const q=drawing.documentToScreen(point);
        const margin=Math.min(q.x,q.y,view.cssWidth-q.x,view.cssHeight-q.y);
        if(margin>best){best=margin;rotation=point;}
        if(margin>14&&point===candidates[preferred]){rotation=point;break;}
      }
    }
    if(drawing&&view&&best<14){
      const q=drawing.documentToScreen(rotation);
      rotation=drawing.screenToDocument({x:Math.min(view.cssWidth-14,Math.max(14,q.x)),y:Math.min(view.cssHeight-14,Math.max(14,q.y))});
    }
    const points=[...padded,rotation];
    if(!keepRatio.checked){
      for(const [i,p] of padded.entries()){
        const other=padded[(i+1)%4]!;
        points.push({x:(p.x+other.x)/2,y:(p.y+other.y)/2});
      }
    }
    return {center,corners,side:candidates.indexOf(rotation),points};
  }
  const pointSelect=document.createElement('select');
  const pointLabel=document.createElement('label');pointLabel.append('制御点',pointSelect);
  const lockPoint=document.createElement('input');lockPoint.type='checkbox';
  const lockLabel=document.createElement('label');lockLabel.append(lockPoint,' この点を固定');
  const positionX=document.createElement('input'),positionY=document.createElement('input');
  for(const input of [positionX,positionY]){input.type='number';input.step='.5';}
  const labelX=document.createElement('label'),labelY=document.createElement('label');
  labelX.append('X（px）',positionX);labelY.append('Y（px）',positionY);
  const gridCols=document.createElement('select'),gridRows=document.createElement('select');
  for(let i=2;i<=6;i++){gridCols.add(new Option(String(i),String(i)));gridRows.add(new Option(String(i),String(i)));}
  const colsLabel=document.createElement('label'),rowsLabel=document.createElement('label');
  colsLabel.append('横方向の点の数',gridCols);rowsLabel.append('縦方向の点の数',gridRows);
  const meshIndex=()=>Number(pointSelect.value);
  function updateMesh(controls:TransformMesh){
    if(!settings.mesh)return;
    change({...settings,mesh:{...settings.mesh,controls}});
  }
  function moveMeshPoint(index:number,p:TransformPoint){
    const mesh=settings.mesh?.controls;
    if(!mesh||placingPoints||busy||!mesh.points[index]||mesh.points[index]!.fixed)return;
    pointSelect.value=String(index);
    updateMesh({...mesh,points:mesh.points.map((point,i)=>i===index?{x:p.x,y:p.y,fixed:false}:point)});
  }
  function selectMeshPoint(){
    const point=settings.mesh?.controls.points[meshIndex()];
    if(!point)return;
    lockPoint.checked=point.fixed;
    lockPoint.disabled=!placingPoints||busy;
    positionX.value=String(Math.round(point.x*10)/10);positionY.value=String(Math.round(point.y*10)/10);
    positionX.disabled=positionY.disabled=point.fixed||placingPoints||busy;
  }
  pointSelect.onchange=selectMeshPoint;
  const moveWithNumbers=()=>{
    const x=positionX.valueAsNumber,y=positionY.valueAsNumber;
    if(Number.isFinite(x)&&Number.isFinite(y))moveMeshPoint(meshIndex(),{x,y});
    else selectMeshPoint();
  };
  positionX.onchange=positionY.onchange=moveWithNumbers;
  lockPoint.onchange=()=>{
    const mesh=settings.mesh?.controls;
    if(mesh)updateMesh({...mesh,points:mesh.points.map((point,index)=>index===meshIndex()?{...point,fixed:lockPoint.checked}:point)});
  };
  const resizeGrid=()=>{
    const mesh=settings.mesh;
    if(mesh?.controls.kind==='grid'){
      try{updateMesh(changeGrid(mesh.bounds,mesh.controls,Number(gridCols.value),Number(gridRows.value)));}
      catch(error){status.textContent=error instanceof Error?error.message:String(error);sync();}
    }
  };
  gridCols.onchange=gridRows.onchange=resizeGrid;
  const addPoint=button('この点の次に追加',()=>{
    const mesh=settings.mesh?.controls;
    if(mesh?.kind==='cage'&&mesh.points.length<36)updateMesh(addCagePoint(mesh,meshIndex()));
  });
  const removePoint=button('追加した点を削除',()=>{
    const mesh=settings.mesh;
    if(mesh?.controls.kind!=='cage')return;
    const index=meshIndex(),point=mesh.controls.source[index];
    if(!point||rectCorners(mesh.bounds).some(p=>p.x===point.x&&p.y===point.y))throw Error('元の範囲を保つため、四隅は削除できません。');
    updateMesh({...mesh.controls,source:mesh.controls.source.filter((_,i)=>i!==index),
      points:mesh.controls.points.filter((_,i)=>i!==index)});
  });
  const pointMode=button('点の配置・固定',()=>{
    placingPoints=!placingPoints;sync();refreshHandles();
    status.textContent=placingPoints?'点の数や固定する点を選べます。':'キャンバス上の点を動かせます。';
  });
  meshTools.append(pointMode,pointLabel,lockLabel,labelX,labelY,colsLabel,rowsLabel,addPoint,removePoint);

  let directCommit=false,session=0;
  // Keep the immutable source and released coordinates. An interrupted
  // render only needs a separate image if Undo visits that pose.
  let streaming=false;
  const releases:Transform[]=[];
  let computing:AbortController|undefined,publishing=false;
  const interrupt=()=>{
    if(!computing)return;
    computing.abort();
    // A synchronous pixel loop cannot observe a posted cancel message.
    // Terminate just the superseded worker, keeping the live overlay.
    previewRunner?.dispose();previewRunner=null;
    computing=undefined;
  };
  let publication:Promise<boolean>|undefined;
  // Expose exactly this commit to following commands. A failed transform
  // must never turn an Undo into the undo of an unrelated earlier edit.
  let settling:TransformSource|undefined;
  let moving:ReturnType<typeof dragPreview>|null=null;
  let prepared:ReturnType<typeof dragPreview>|null=null;
  let prepareFrame=0;
  function endMotion(){
    cancelAnimationFrame(prepareFrame);
    source?.drawing.showMovingFrame(null);
    moving?.release();prepared?.release();
    moving=prepared=null;
  }
  function prepareMotion(current:TransformSource){
    return dragPreview(current,originalDraft??(current.lease?undefined:current.pixels),()=>protectionVisible.checked);
  }
  function showGeometry(current:TransformSource,next:Transform,prime=false){
    if(!moving){
      moving=prepared??prepareMotion(current);
      prepared=null;
    }
    const instance=moving,ticket=previewId;
    const currentPose=()=>ticket===previewId&&moving===instance&&source===current&&!compare.checked&&
      !editingOriginal&&current.valid();
    const show=(ok:boolean)=>{
      if(!ok||!currentPose())return false;
      const frame=current.stage?.show(instance.frame)??instance.frame;
      current.drawing.showMovingFrame(frame,instance.refresh);
      return true;
    };
    const result=instance.move(next,false,currentPose,false,prime);
    return typeof result==='boolean'?show(result):result.then(show);
  }
  function showRaster(current:TransformSource,image:ImageData,pose?:Transform,region?:import('./motionRegion').MotionRegion){
    if(current.stage){
      current.drawing.showMovingFrame(current.stage.showPixels(image,false,pose,region));
    }else{
      current.drawing.showArtworkPreview(image);
      endMotion();
    }
  }
  let readoutFrame=0,readoutPose:Transform|undefined;
  function stopReadout(){
    if(readoutFrame)cancelAnimationFrame(readoutFrame);
    readoutFrame=0;readoutPose=undefined;
  }
  function renderReadout(){
    readoutFrame=0;
    const next=readoutPose;readoutPose=undefined;
    if(!next||!source||!editingHandles||busy)return;
    textOnly(status,'X '+Math.round(next.dx)+'　Y '+Math.round(next.dy)+'　'+Math.round(next.sx*100)+'% × '+Math.round(next.sy*100)+'%　'+Math.round(next.angle*10)/10+'°');
  }
  function dragTransform(next:Transform,finish:boolean){
    if(finish)stopReadout();
    if((busy&&!streaming)||!source?.valid())return;
    if(streaming)interrupt();
    const layered=source.motionMask?.enabled||source.stage?.motion.clip||source.stage?.motion.followers.length;
    if(next.mode==='affine'&&!compare.checked&&!source.postPaint?.length&&(!layered||finish)){
      latestPose=null;++previewId;previewAbort?.abort();
      if(highQualityPreviewTimer!==null)clearTimeout(highQualityPreviewTimer);
      if(!finish&&source.compositePreview)void refreshPreview(next);
      else void showGeometry(source,next);
      if(!finish){
        // The geometry above follows each input. Only the text readout
        // is coalesced, so high-frequency pens cannot queue extra layouts.
        readoutPose=next;
        if(!readoutFrame)readoutFrame=requestAnimationFrame(renderReadout);
        return;
      }
    }
    if(!finish){void refreshPreview(next);return;}
    if(streaming){
      releases.push(next);
      settings=next;
      refreshHandles();
      return;
    }
    directCommit=next.mode==='affine';
    try{
      change(next);
      if(directCommit)draft.finishDrag(()=>{
        // A failed drag must not keep retrying a stale target on every click.
        reset(status.textContent||'移動を確定できませんでした。');
      });
    }finally{directCommit=false;}
  }
  function refreshHandles(){
    if(!usesHandles(settings.mode)){if(editingHandles)stopGesture();return;}
    if(!source||!editingHandles)return;
    if(settings.mode==='affine'){
      const handles=affineHandles(settings,source.bounds),{center,points}=handles;
      rotationSide=handles.side;ownedGesture=source.drawing;
      const bounds=source.bounds,base=settings;
      const resize=(index:number,point:TransformPoint):Transform=>{
        if(index>=5){
          const initial=points[index]!;
          return stretchEdge(base,index,{x:point.x-initial.x,y:point.y-initial.y},bounds.width,bounds.height);
        }
        const old=handles.corners[index]??points[index]!,ox=old.x-center.x,oy=old.y-center.y;
        const dx=point.x-center.x+old.x-points[index]!.x,dy=point.y-center.y+old.y-points[index]!.y;
        if(index===4){
          const delta=Math.atan2(dy,dx)-Math.atan2(oy,ox);
          return {...base,angle:(base.angle+delta*180/Math.PI+540)%360-180};
        }
        if(keepRatio.checked){
          const ratio=(dx*ox+dy*oy)/(ox*ox+oy*oy||1);
          return Math.abs(ratio)<.001?base:{...base,sx:base.sx*ratio,sy:base.sy*ratio};
        }
        const start=rectCorners(bounds)[index]!,x=start.x-base.cx,y=start.y-base.cy;
        const rad=base.angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
        const sx=Math.abs(x)>1e-6?(dx*cos+dy*sin-base.shear*y)/x:base.sx;
        const sy=Math.abs(y)>1e-6?(dy*cos-dx*sin)/y:base.sy;
        return !Number.isFinite(sx*sy)||Math.abs(sx*sy)<1e-6?base:{...base,sx,sy};
      };
      let highlighted=false,translated=false;
      const adjust=(input:Transform,kind:'pair'|'move'|'resize'|'rotate',finish:boolean)=>{
        const zoom=source?.drawing.viewState?.zoom??1;
        let {angle,sx,sy}=input;
        const labels:string[]=[];
        if(skipSnap){highlighted=false;if(finish)skipSnap=false;return input;}
        if(snapShape.checked&&kind!=='move'&&(kind!=='resize'||keepRatio.checked)){
          const near=Math.round(angle/45)*45;
          if(kind!=='resize'&&Math.abs(near-angle)<3){angle=near;labels.push(near+'°');}
          if(kind!=='rotate'){
            if(Math.abs(Math.abs(sx)-1)<.035&&Math.abs(Math.abs(sy)-1)<.035){
              sx=Math.sign(sx);sy=Math.sign(sy);labels.push('100%');
            }
          }
        }
        let next={...input,sx,sy,angle};
        if(kind==='move'||kind==='pair'){
          const corners=affineCorners(next,bounds).corners,xs=corners.map(p=>p.x),ys=corners.map(p=>p.y);
          const p=snapPoint({x:0,y:0},{x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)},zoom,false);
          next={...next,dx:next.dx+p.x,dy:next.dy+p.y};
          if(marks?.x.label||marks?.y.label)labels.push('位置');
        }
        highlighted=!finish&&!!labels.length;
        textOnly(snapStatus,finish?'':labels.join(' · '));
        return next;
      };
      let links=handles.corners;
      let pose:Transform|undefined;
      const guide=(pose:Transform)=>{
        const frame=affineHandles(pose,bounds,handles.side);
        links=frame.corners;
        return frame.points;
      };
      const touch=directTouch(base,points,ownedGesture.viewState?.zoom??1,resize,adjust,(next,finish)=>{
        dragTransform(next,finish);return guide(next);
      });
      releaseGesture=ownedGesture.setCanvasEditGesture({path:false,width:2,color:'#ffb742',complete:()=>{},
        cancel:()=>{highlighted=translated=false;pose=undefined;guide(base);void refreshPreview();},
        queueInputWhileBusy:()=>streaming,pointEdit:{points,touch,anchor:true,get highlighted(){return highlighted;},accent:keepRatio.checked?'corners':'edges',get links(){return links;},edges:[[0,1],[1,2],[2,3],[3,0]],closed:false,
          translation:(dx,dy)=>{
            // Anchor the guide to the same snapped position as the pixels.
            if(!dx&&!dy){
              if(!translated)return;
              pose=base;highlighted=false;marks=null;textOnly(snapStatus,'');
              return guide(base);
            }
            translated=true;
            pose=adjust({...base,dx:base.dx+dx,dy:base.dy+dy},'move',false);
            return guide(pose);
          },
          translate:(dx,dy,finish)=>{
            if(!dx&&!dy){
              // Pointerup cancels an outstanding animation frame. A drag
              // back to its origin must also retire the last installed pose.
              if(translated&&finish){
                translated=highlighted=false;pose=undefined;marks=null;skipSnap=false;
                guide(base);textOnly(snapStatus,'');void refreshPreview();
              }
              return;
            }
            translated=!finish;
            const raw={x:base.dx+dx,y:base.dy+dy};
            dragTransform(adjust({...base,dx:raw.x,dy:raw.y},'move',finish),finish);
          },
          geometry:(i,p)=>{
            pose=adjust(resize(i,p),i===4?'rotate':'resize',false);
            return guide(pose);
          },
          preview:()=>{if(pose)dragTransform(pose,false);pose=undefined;},
          commit:(i,p)=>dragTransform(adjust(resize(i,p),i===4?'rotate':'resize',true),true)}});
      return;
    }
    const mesh=meshMode(settings.mode)?settings.mesh?.controls:null;
    const points=mesh?.points??settings.quadrilateral?.corners;
    if(!points)return;
    ownedGesture=source.drawing;
    if(!mesh&&quickPerspective&&settings.mode==='projective'&&settings.quadrilateral){
      const quad=settings.quadrilateral;
      let grab:TransformPoint|null=null,shown=quad.corners;
      // A finger may land beside a corner. Start at the handle, and use
      // identical coordinates for the outline, artwork and final position.
      const drag=(index:number,p:TransformPoint)=>{
        grab??=p;
        const corner=quad.corners[index]!;
        return trapezoidCorners(quad.corners,index,{x:corner.x+(p.x-grab.x),y:corner.y+(p.y-grab.y)});
      };
      const cancel=()=>{
        grab=null;
        if(shown!==quad.corners){shown=quad.corners;void refreshPreview();}
      };
      releaseGesture=ownedGesture.setCanvasEditGesture({path:true,width:2,color:'#ffb742',complete:()=>{},cancel,
        pointEdit:{points:quad.corners,accent:'corners',geometry:drag,
          preview:(index,p)=>{
            const corners=drag(index,p);
            if(corners===shown)return;
            shown=corners;
            void refreshPreview({...settings,quadrilateral:{...quad,corners}});
          },
          commit:(index,p)=>{
            const corners=drag(index,p);
            if(corners===quad.corners)return cancel();
            setCorners(corners);
          }}});
      return;
    }
    // A one-shot snap override belongs to release, never consume it
    // during a preview or on a cancelled drag.
    const project=(p:TransformPoint)=>skipSnap?p:snapPoint(p,null,1,false);
    let projected:TransformQuad|undefined;
    releaseGesture=ownedGesture.setCanvasEditGesture({path:true,width:2,color:'#ffb742',complete:()=>{},
      cancel:()=>{if(!busy&&source)void refreshPreview();},pointEdit:mesh?
      {immediatePreview:true,anchor:true,project,points,edges:meshEdges(mesh),fixed:mesh.points.map(point=>placingPoints||point.fixed),closed:false,
        preview:(index,p)=>{
          if(!settings.mesh||placingPoints||mesh.points[index]?.fixed)return;
          const controls={...mesh,points:mesh.points.map((point,i)=>i===index?{x:p.x,y:p.y,fixed:false}:point)};
          void refreshPreview({...settings,mesh:{...settings.mesh,controls}});
        },commit:(index,point)=>moveMeshPoint(index,snapPoint(point,null))}
      :{points,anchor:true,project,geometry:(index,p)=>{
        const quad=settings.quadrilateral!;
        return projected=dragCorner(quad.corners,index,p,settings.mode==='skew');
      },preview:()=>{
        const quad=settings.quadrilateral;
        if(quad&&projected)void refreshPreview({...settings,quadrilateral:{...quad,corners:projected}});
      },commit:(index,point)=>moveCorner(index,snapPoint(point,null))}});
  }
  function stopGesture(keepFrame=false){
    stopReadout();
    if(!keepFrame)endMotion();
    else moving?.cancel();
    invalidateOriginalPreview(false);originalCommitQueue.length=0;
    releaseGesture?.();releaseGesture=undefined;ownedGesture=null;editingHandles=false;
  }
  function invalidateOriginalPreview(restore:boolean){
    originalPreviewEpoch++;originalPreviewInput=null;originalPreviewPreset=null;originalPreviewSeed=null;
    if(restore)paintOriginal();
  }
  function requestOriginalStrokePreview(samples:readonly Sample[]){
    if(!editingOriginal||!source?.valid()||busy||!samples.length||!source.drawing.preset)return;
    originalPreviewPreset??=structuredClone(source.drawing.preset);
    if(!originalPreviewSeed){const values=crypto.getRandomValues(new Uint32Array(2));originalPreviewSeed=[values[0]!,values[1]!];}
    originalPreviewInput=[...samples];
    void pumpOriginalStrokePreview();
  }
  async function pumpOriginalStrokePreview(){
    if(originalPreviewRunning)return;
    const current=source,runner=previewRunner,epoch=originalPreviewEpoch;
    if(!current||!runner)return;
    originalPreviewRunning=true;
    try{
      while(originalPreviewInput&&editingOriginal&&source===current&&epoch===originalPreviewEpoch){
        const samples=originalPreviewInput,preset=originalPreviewPreset,seed=originalPreviewSeed;
        originalPreviewInput=null;if(!preset||seed===null)break;
        const view=current.drawing.viewportRect;
        const size=originalPreviewSize(current.width,current.height,view.width,view.height,window.devicePixelRatio||1);
        const pixels=await runner.run({pixels:originalDraft??current.pixels,width:current.width,height:current.height,
          settings:{...initialTransform,interpolation:'nearest'},selection:null,postPaint:[],
          outputWidth:size.width,outputHeight:size.height,
          originalStroke:{preset,samples,seed,alphaLocked:current.originalAlphaLocked===true}});
        if(epoch===originalPreviewEpoch&&editingOriginal&&source===current&&current.valid()){
          current.drawing.showArtworkPreview(new ImageData(pixels,size.width,size.height),true);
          current.drawing.showCanvasEditTrace(false);
        }
      }
    }catch(error){if(epoch===originalPreviewEpoch)status.textContent=error instanceof Error?error.message:String(error);}
    finally{originalPreviewRunning=false;if(originalPreviewInput&&editingOriginal)void pumpOriginalStrokePreview();}
  }
  function paintOriginal(){
    const current=source;
    if(!editingOriginal||!current)return;
    const view=current.drawing.viewportRect;
    const size=originalPreviewSize(current.width,current.height,view.width,view.height,window.devicePixelRatio||1);
    const ratio=Math.min(size.width/current.width,size.height/current.height);
    originalCanvas.width=Math.max(1,Math.round(current.width*ratio));
    originalCanvas.height=Math.max(1,Math.round(current.height*ratio));
    const context=originalCanvas.getContext('2d');
    if(!context)return;
    const input=originalDraft??current.pixels,scaled=context.createImageData(originalCanvas.width,originalCanvas.height);
    for(let y=0;y<scaled.height;y++)for(let x=0;x<scaled.width;x++){
      const source=(Math.min(current.height-1,Math.floor(y/ratio))*current.width+Math.min(current.width-1,Math.floor(x/ratio)))*4;
      const at=(y*scaled.width+x)*4;
      scaled.data[at]=input[source]!;scaled.data[at+1]=input[source+1]!;
      scaled.data[at+2]=input[source+2]!;scaled.data[at+3]=input[source+3]!;
    }
    context.putImageData(scaled,0,0);
    originalCanvas.hidden=!!ownedGesture; // The main drawing canvas is now the editor.
    current.drawing.showArtworkPreview(scaled,true);
  }
  function originalSample(event:PointerEvent):Sample{
    const rect=originalCanvas.getBoundingClientRect(),current=source!;
    return {x:(event.clientX-rect.left)*current.width/rect.width,y:(event.clientY-rect.top)*current.height/rect.height,
      t:event.timeStamp,pointerType:event.pointerType,pressure:event.pointerType==='pen'?event.pressure:.5};
  }
  originalCanvas.onpointerdown=event=>{
    if(!source?.valid()||!editingOriginal||busy||originalPointer!==null||event.button!==0)return;
    originalPointer=event.pointerId;originalInput=[originalSample(event)];originalCanvas.setPointerCapture(event.pointerId);event.preventDefault();
  };
  originalCanvas.onpointermove=event=>{
    if(originalPointer!==event.pointerId)return;
    const samples=event.getCoalescedEvents?.()??[];
    for(const item of samples.length?samples:[event]){
      if(originalInput.length>=8192)break;
      originalInput.push(originalSample(item));
    }
    const context=originalCanvas.getContext('2d'),rect=originalCanvas.getBoundingClientRect();
    if(context){
      context.fillStyle='#ecad47';
      context.beginPath();context.arc((event.clientX-rect.left)*originalCanvas.width/rect.width,
        (event.clientY-rect.top)*originalCanvas.height/rect.height,1.5,0,2*Math.PI);context.fill();
    }
  };
  originalCanvas.onpointercancel=()=>{originalPointer=null;originalInput=[];paintOriginal();};
  async function commitOriginalStroke(input:readonly Sample[],seed:[number,number]=[0,0],presetOverride:FoundationPreset|null=null){
    const current=source,preset=presetOverride??current?.drawing.preset;
    if(!current||!editingOriginal||!input.length||!current.valid()||!preset)return;
    originalCommitQueue.push({source:current,samples:[...input],seed,preset:structuredClone(preset)});
    if(originalCommitRunning)return;
    originalCommitRunning=true;
    try{while(originalCommitQueue.length){
      const next=originalCommitQueue.shift()!;
      if(next.source===source&&editingOriginal&&next.source.valid())await applyOriginalStroke(next.samples,next.seed,next.preset);
    }}finally{originalCommitRunning=false;}
  }
  async function applyOriginalStroke(input:readonly Sample[],seed:[number,number],preset:FoundationPreset){
    const current=source;
    if(!current||!editingOriginal||!input.length||!current.valid())return;
    busy=true;sync();
    try{
      const builder=new CanonicalBuilder(preset,seed,0,current.originalAlphaLocked?{alphaLocked:true}:{});
      for(const point of input)builder.accept(point);
      const last=input.at(-1)!;
      builder.release({...last,phase:'release'});builder.finish();
      const record=builder.record(),prior=originalDraft??current.pixels;
      const edited=await replayBrushPasses([{selection:null,records:[record]}],
        current.width,current.height,prior.slice());
      if(!current.valid()||source!==current||!editingOriginal)
        throw Error('編集する作品が変わりました。');
      saveOriginalStep(originalUndo,prior);originalRedo.length=0;originalDraft=edited;draft.mark();
      paintOriginal();status.textContent='元の絵に反映しました。続けて描くか「変形後の確認」で戻れます。';
    }catch(error){
      status.textContent=error instanceof Error?error.message:String(error);
      if(source===current&&editingOriginal)paintOriginal();
    }finally{busy=false;sync();}
  }
  originalCanvas.onpointerup=event=>{
    if(!editingOriginal||originalPointer!==event.pointerId)return;
    const input=[...originalInput,originalSample(event)];originalPointer=null;originalInput=[];
    void commitOriginalStroke(input);
  };
  const openOriginal=button('元の絵に描く',()=>{
    if(!source?.initial||!source.valid())throw Error('変形を保持したレイヤーで「変形を始める」を押してください。');
    if(editingOriginal){
      if(originalPointer!==null)throw Error('ペンを離してから候補を確かめてください。');
      editingOriginal=false;stopGesture();originalCanvas.hidden=true;
      source.drawing.showArtworkPreview(null);
      status.textContent='変形後の候補を確認できます。';void refreshPreview();
    }else{
      stopGesture();editingOriginal=true;previewAbort?.abort();
      source.drawing.showArtworkPreview(null);preview.hidden=true;
      ownedGesture=source.drawing;
      releaseGesture=ownedGesture.setCanvasEditGesture({
        path:false,width:Math.max(1,source.drawing.brushSize),color:'#ecad47',
        complete:()=>{},
        updateSamples:requestOriginalStrokePreview,
        cancel:()=>invalidateOriginalPreview(true),
        completeSamples:samples=>{
          const preset=originalPreviewPreset,seed:[number,number]=originalPreviewSeed??[0,0];
          invalidateOriginalPreview(false);void commitOriginalStroke(samples,seed,preset);
        }
      });
      status.textContent='制作キャンバス上で変形前の元画像を編集できます。現在のブラシや消しゴム、ペンの筆圧が使えます。';
      paintOriginal();
    }
    sync();
  });
  const undoOriginal=button('元の絵の編集を戻す',()=>{
    const previous=originalUndo.pop();
    if(!previous||!source)return;
    saveOriginalStep(originalRedo,originalDraft??source.pixels);
    originalDraft=previous===source.pixels?undefined:previous;paintOriginal();sync();
  });
  const redoOriginal=button('元の絵の編集をやり直す',()=>{
    const next=originalRedo.pop();
    if(!next||!source)return;
    saveOriginalStep(originalUndo,originalDraft??source.pixels);
    draft.mark();originalDraft=next===source.pixels?undefined:next;paintOriginal();sync();
  });
  const newAbove=button('変形の上に描画用レイヤーを追加',async()=>{
    await addAbove();status.textContent='新しい描画用レイヤーを選びました。';
  });
  const start=button('変形を始める',()=>begin());
  let preparing:Promise<void>|undefined;
  async function begin(fromVisible=false){
    let done!:()=>void;
    preparing=new Promise(resolve=>{done=resolve;});
    busy=true;sync();status.textContent='変形する絵を準備しています。';
    try{
      const request=++session;
      const needed=()=>request===session&&panel.open;
      warmMotion();
      const captured=await capture(target.value as Target,fromVisible,needed);
      if(!needed()||!captured.valid()){captured.stage?.release();return;}
      rotationSide=-1;source=captured;previewRunner?.dispose();previewRunner=createTransformPreviewRunner();undo=[];redo=[];originalDraft=undefined;originalUndo.length=originalRedo.length=0;editingOriginal=false;
      settings=source.initial??{...initialTransform,cx:source.bounds.x+source.bounds.width/2,cy:source.bounds.y+source.bounds.height/2};
      quickPerspective=settings.mode==='projective';
      status.textContent=[source.maskLink===undefined?'':source.maskLink?'マスク連動':'マスク固定',
        source.compositePreview?'手を離すと重なりを反映':''].filter(Boolean).join(' · ');
      editingHandles=usesHandles(settings.mode);placingPoints=false;refreshHandles();compare.checked=false;
    }finally{busy=false;preparing=undefined;done();sync();}
    // The live layer already shows the exact initial pose, including a saved
    // transform. Keep it until the first edit. Prepare native pieces off-DOM.
    const captured=source;
    if(!captured)return;
    if(captured.underlay||!captured.stage){void refreshPreview();return;}
    if(settings.mode==='affine'&&!captured.postPaint?.length){
      const warm=()=>{
        if(source!==captured||busy||moving||originalDraft||editingOriginal||!captured.valid()||settings.mode!=='affine')return;
        prepared??=prepareMotion(captured);
        if(!prepared.move(settings,true))prepareFrame=requestAnimationFrame(warm);
      };
      if(captured.lease)warm();
      else prepareFrame=requestAnimationFrame(warm);
    }
    void refreshPreview();
  }
  const back=button('直前の調整を戻す',()=>{const prior=undo.pop();if(prior){redo.push(settings);settings=prior;editingHandles=usesHandles(settings.mode)||editingHandles;sync();refreshHandles();void refreshPreview();}});
  const forward=button('調整をやり直す',()=>{const next=redo.pop();if(next){draft.mark();undo.push(settings);settings=next;editingHandles=usesHandles(settings.mode)||editingHandles;sync();refreshHandles();void refreshPreview();}});
  const flipX=button('左右反転',()=>change({...settings,sx:-settings.sx}));
  const flipY=button('上下反転',()=>change({...settings,sy:-settings.sy}));
  const direct=button('絵の上で位置を指定',()=>{
    if(!source?.valid())throw Error('作品が変更されました。変形を開始し直してください。');
    stopGesture(true);
    if(settings.mode==='liquify'){armLiquify();return;}
    if(usesHandles(settings.mode)){
      editingHandles=true;placingPoints=false;sync();refreshHandles();status.textContent=settings.mode==='affine'?'四隅を動かして拡縮、上の点を動かして回転できます。':'キャンバス上の点をドラッグできます。';return;
    }
    ownedGesture=source.drawing;
    status.textContent='絵をタップして中心を指定するか、ドラッグして移動します。';
    releaseGesture=ownedGesture.setCanvasEditGesture({path:true,width:2,color:'#ffb742',complete:points=>{
      releaseGesture?.();releaseGesture=undefined;ownedGesture=null;
      const first=points[0],last=points.at(-1);
      if(!first||!last||!source?.valid())return;
      const dx=last.x-first.x,dy=last.y-first.y;
      if(settings.mode==='mesh'||settings.mode==='push')change({...settings,cx:first.x,cy:first.y,warpX:dx,warpY:dy});
      else if(Math.hypot(dx,dy)<1||settings.mode!=='affine')change({...settings,cx:first.x,cy:first.y});
      else {
        const point=snapPoint({x:settings.dx+dx,y:settings.dy+dy},source.bounds);
        change({...settings,dx:point.x,dy:point.y});
      }
    }});
  });
  const liquifyFields=document.createElement('fieldset');
  const liquifyTitle=document.createElement('legend');liquifyTitle.textContent='ゆがみブラシ';liquifyFields.append(liquifyTitle);
  const brushMode=document.createElement('select');
  for(const [mode,label] of [
    ['push','押す'],['expand','膨らませる'],['pinch','縮める'],['twist','回す'],['restore','なぞった場所を戻す'],
    ['protect','なぞった場所を保護'],['unprotect','保護を消す']
  ])brushMode.add(new Option(label,mode));
  const modeLabel=document.createElement('label');modeLabel.append('作用',brushMode);
  const protectionVisible=document.createElement('input');protectionVisible.type='checkbox';protectionVisible.checked=true;
  const protectionLabel=document.createElement('label');protectionLabel.append(protectionVisible,' 仮表示に保護した範囲を表示');
  liquifyFields.append(modeLabel,protectionLabel);
  protectionVisible.onchange=()=>void refreshPreview();
  brushMode.onchange=()=>{if(ownedGesture)armLiquify();};
  function armLiquify(){
    const current=source;
    if(!current)return;
    if(!current.valid()){reset('変形する対象が変わったため、以前の候補を取り消しました。');return;}
    stopGesture(true);
    const mode=brushMode.value as LiquifyStroke['mode'];
    ownedGesture=current.drawing;
    status.textContent='なぞると変形し、離すと一筆分が反映されます。';
    let previewing=false;
    function pose(points:Parameters<typeof makeLiquifyStroke>[3]):Transform|null{
      const stroke=makeLiquifyStroke(mode,settings.radius,mode==='protect'||mode==='unprotect'?1:settings.strength,points);
      if(!stroke)return null;
      const prior=settings.liquify??[];
      if(prior.length>=512||prior.reduce((total,item)=>total+item.points.length,stroke.points.length)>32_768)
        throw Error('ゆがみの操作数が上限に達しました。');
      return {...settings,liquify:[...prior,stroke]};
    }
    function restore(){
      if(!previewing)return;
      previewing=false;
      latestPose=null;
      if(!busy&&source===current)void refreshPreview();
    }
    releaseGesture=ownedGesture.setCanvasEditGesture({
      path:false,width:settings.radius*2,color:mode==='protect'||mode==='unprotect'?'#3c99e8':'#ffb742',
      update:points=>{
        if(busy||source!==current||!current.valid()||compare.checked)return;
        try{
          const next=pose(points);
          if(next){previewing=true;void refreshPreview(next);}
        }catch{restore();} // Report invalid strokes only on release.
      },
      cancel:restore,
      complete:points=>{
        if(busy||source!==current)return;
        if(!current.valid()){reset('変形する対象が変わったため、以前の候補を取り消しました。');return;}
        try{
          const next=pose(points);
          if(!next)return restore();
          change(next);
          previewing=false;
        }catch(error){restore();status.textContent=error instanceof Error?error.message:String(error);}
      }
    });
  }
  const vanishing=button('消失点を置く',()=>{
    if(!source?.valid()||settings.mode!=='projective')throw Error('遠近・四隅モードで変形を始めてください。');
    stopGesture();ownedGesture=source.drawing;
    status.textContent='上辺の奥に、線が集まる位置をタップしてください。';
    releaseGesture=ownedGesture.setCanvasEditGesture({path:false,width:2,color:'#ffb742',complete:points=>{
      stopGesture();editingHandles=true;
      try{if(points[0]&&settings.quadrilateral)setCorners(cornersTowardVanishingPoint(settings.quadrilateral.corners,points[0]));}
      catch(error){status.textContent=error instanceof Error?error.message:String(error);}
      refreshHandles();
    }});
  });
  const bakeButton=button('適用済みの変形を画像に焼き込む',async()=>{
    await bake();status.textContent='変形を画像に焼き込みました。直前のUndoで編集できる状態に戻せます。';
  });
  const toggleEffect=button('変形を表示・非表示',async()=>{
    const message=await changeEnabled(false);if(message)status.textContent=message;
  });
  const removeEffect=button('元の絵に戻して変形を外す',async()=>{
    const message=await changeEnabled(true);if(message)status.textContent=message;
  });
  const finishEditing=()=>{
    session++;reset('変形を終了しました。');
    document.dispatchEvent(new Event('illustro:transform-finished'));
  };
  const cancel=button('取り消す',finishEditing);
  const draft=editSession(panel,async()=>{
    if(!undo.length&&!originalDraft){reset('変形を終了しました。');return;}
    const current=source;
    if(!current?.valid())throw Error('作品が変更されました。変形を開始し直してください。');
    const fromDrag=directCommit;const choice=settings;
    inverseTransform(choice,current.width,current.height);
    streaming=!!(fromDrag&&current.continuousAffine&&choice.mode==='affine'&&editingHandles&&!originalDraft&&!compare.checked);
    busy=true;sync();status.textContent=streaming?'調整を続けられます。':'変形を計算しています。';previewAbort?.abort();
    let publish!:(ok:boolean)=>void;
    publication=new Promise<boolean>(resolve=>{publish=resolve;});
    let committed=false;
    if(current.transferBlocks&&!originalDraft&&current.width*current.height>2*1024*1024)
      current.drawing.prepareRasterProjection?.();
    if(streaming){
      releases.push(choice);
      try{
        while(releases.length){
          // Do not send an image while the next gesture is still moving.
          // A canceled gesture leaves the last released pose in place.
          if(current.drawing.inputActive)await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
          if(!current.valid()||source!==current)throw Error('変形対象が変わりました。');
          if(current.drawing.inputActive)continue;
          const count=releases.length,pose=releases[count-1]!;
          const request=computing=new AbortController(),signal=request.signal;
          const details:AffineDetails={signal};
          try{
            const path=pose.interpolation==='area'?undefined:await current.lineCenters?.();
            if(signal.aborted)continue;
            previewRunner??=createTransformPreviewRunner();
            const pixels=await previewRunner.finish({pixels:current.lease??current.pixels,width:current.width,height:current.height,
              settings:pose,selection:current.selection,outputWidth:current.width,outputHeight:current.height,
              ...(path?.length?{path}:{}),...(current.outline?{outline:current.outline}:{}),...(current.selection?{moveBounds:current.bounds}:{})},signal,details,!!current.transferBlocks);
            if(signal.aborted)continue;
            if(!current.valid()||source!==current)throw Error('計算中に作品が変更されました。');
            if(count>1)details.steps=Object.freeze(releases.slice(0,count-1).map(
              ({dx,dy,sx,sy,angle,shear,cx,cy,interpolation})=>Object.freeze({dx,dy,sx,sy,angle,shear,cx,cy,interpolation})));
            await current.apply(pose,pixels,undefined,details);
            if(!current.valid()||source!==current)throw Error('変形中に編集対象が変更されました。');
            releases.splice(0,count);
            current.initial=pose;
          }catch(error){
            if(!signal.aborted||error!==signal.reason)throw error;
          }finally{publishing=false;if(computing===request)computing=undefined;}
        }
        undo=[];redo=[];
        if(!current.drawing.inputActive){
          current.drawing.showArtworkPreview(null);
          if(moving){current.drawing.showMovingFrame(null);prepared=moving;moving=null;}
        }
        status.textContent='変形を適用しました。';
        if(!editingHandles)reset(status.textContent);
        committed=true;
      }finally{
        publish(committed);publication=undefined;
        releases.length=0;streaming=false;busy=false;sync();
      }
      return;
    }
    settling=current;
    try{
      const mapped=cornerMode(choice.mode)||meshMode(choice.mode);
      const path=mapped&&choice.interpolation!=='area'&&!current.underlay&&target.value!=='boundary'
        ?await current.lineCenters?.():undefined;
      const details:AffineDetails={retireInput:!!current.lease};
      previewRunner??=createTransformPreviewRunner();
      const [pixels,prepared]=await Promise.all([previewRunner.finish({pixels:originalDraft??current.lease??current.pixels,width:current.width,height:current.height,
        settings:choice,selection:current.selection,outputWidth:current.width,outputHeight:current.height,
        ...(path?.length?{path}:{}),...(current.outline?{outline:current.outline}:{}),
        ...(current.selection&&mapped?{moveBounds:current.bounds}:{})},undefined,details,!!current.transferBlocks&&!originalDraft),current.prepareLinkedMask?.(choice)]);
      if(prepared)details.linkedMask=prepared;
      if(!current.valid())throw Error('計算中に作品が変更されました。');
      await current.apply(choice,pixels,originalDraft,details);
      const resume=fromDrag&&editingHandles&&choice.mode==='affine'&&panel.open;
      reset('変形を適用しました。');
      committed=true;
      // Let queued tool changes run before preparing another drag.
      const request=session;
      if(resume)requestAnimationFrame(()=>{if(request===session&&panel.open&&!busy&&!source){target.value='layer';start.click();}});
    }finally{publish(committed);publication=undefined;publishing=false;settling=undefined;busy=false;sync();}
  },status,finishEditing);
  // A failed save restores the draft after the busy state has been cleared.
  document.addEventListener('illustro-draft-change',()=>{if(source&&draft.dirty()&&!busy)sync();});
  function reset(message:string){
    stopReadout();
    draft.cancel();quickPerspective=false;quickBase=null;
    cancelAnimationFrame(motionFrame);motionFrame=0;
    latestPose=null;source?.drawing.showArtworkPreview(null);stopGesture();source?.stage?.release();source=null;originalPointer=null;originalInput=[];originalDraft=undefined;originalUndo.length=originalRedo.length=0;editingOriginal=false;originalCanvas.hidden=true;marks=null;skipSnap=false;snapStatus.textContent='';previewId++;previewAbort?.abort();previewRunner?.dispose();previewRunner=null;
    if(highQualityPreviewTimer!==null)clearTimeout(highQualityPreviewTimer);
    highQualityPreviewTimer=null;
    preview.hidden=true;status.textContent=message;sync();
  }
  function change(next:Transform){
    if(!source||busy)return;
    const prior=quickBase??settings;quickBase=null;
    if(next.mode!==prior.mode){
      stopGesture(true);
      if(cornerMode(next.mode)){
        if(!next.quadrilateral||next.mode==='skew')next={...next,quadrilateral:{bounds:source.bounds,corners:rectCorners(source.bounds)}};
      }
      if(meshMode(next.mode)&&(!next.mesh||
        (next.mode==='mesh-grid'&&next.mesh.controls.kind!=='grid')||
        (next.mode==='cage'&&next.mesh.controls.kind!=='cage'))){
        next={...next,mesh:{bounds:source.bounds,controls:next.mode==='mesh-grid'?gridMesh(source.bounds):cageMesh(source.bounds)}};
      }
      editingHandles=usesHandles(next.mode);placingPoints=false;
    }
    draft.mark();undo.push(prior);
    // Limit the retained transform snapshots including liquify stroke points.
    while(undo.length>48||undo.reduce((total,step)=>total+(step.liquify?.reduce((sum,stroke)=>sum+stroke.points.length,0)??0),0)>196608)
      undo.shift();
    redo=[];settings=next;sync();refreshHandles();
    if(next.mode==='liquify'&&ownedGesture&&prior.radius!==next.radius)armLiquify();
    if(!directCommit)void refreshPreview();
  }
  function sync(){
    const bar=document.getElementById('studioSelection');
    if(source&&bar&&quick.parentElement!==bar)bar.prepend(quick);
    quick.hidden=!source||editingOriginal||streaming&&!editingHandles;
    const active=settings.mode==='affine'?(keepRatio.checked?'normal':'stretch'):
      settings.mode==='projective'&&quickPerspective?'trapezoid':'';
    for(const item of quick.querySelectorAll('button')){
      item.ariaPressed=String(item.dataset.transformMode===active);
      item.disabled=busy||!source;
    }
    const usingCorners=!!source&&cornerMode(settings.mode),liquify=!!source&&settings.mode==='liquify';
    liquifyFields.hidden=!liquify;liquifyFields.disabled=busy;
    const mesh=source&&meshMode(settings.mode)?settings.mesh?.controls:undefined;
    meshFields.hidden=!mesh;meshFields.disabled=busy;
    if(mesh){
      const before=meshIndex();
      pointSelect.replaceChildren(...mesh.points.map((point,index)=>new Option(
        '点 '+(index+1)+(point.fixed?'（固定）':''),String(index))));
      pointSelect.value=String(Math.max(0,Math.min(mesh.points.length-1,before||0)));
      pointMode.textContent=placingPoints?'点を動かす':'点の配置・固定';
      colsLabel.hidden=rowsLabel.hidden=mesh.kind!=='grid'||!placingPoints;
      if(mesh.kind==='grid'){gridCols.value=String(mesh.columns);gridRows.value=String(mesh.rows);}
      addPoint.hidden=removePoint.hidden=mesh.kind!=='cage'||!placingPoints;
      addPoint.disabled=mesh.points.length>=36;
      selectMeshPoint();
    }
    cornerFields.hidden=!usingCorners;
    for(let i=0;i<pointInputs.length;i++){
      const point=settings.quadrilateral?.corners[Math.floor(i/2)];
      pointInputs[i]!.value=point?String(Math.round((i%2?point.y:point.x)*100)/100):'';
      pointInputs[i]!.disabled=busy;
    }
    for(const [key,input] of inputs){
      const value=settings[key];
      input.value=typeof value==='number'?String(Math.round(value*10000)/10000):String(value);
      input.disabled=!source||busy;
      if(input.parentElement)input.parentElement.hidden=
        ((usingCorners||!!mesh)&&key!=='mode'&&key!=='interpolation')||
        (liquify&&!['mode','interpolation','radius','strength'].includes(key));
    }
    start.disabled=busy||!!source;target.disabled=busy||!!source;cancel.disabled=!source||busy;
    apply.disabled=busy||!source||!draft.dirty();
    apply.hidden=!draft.dirty();
    cancel.dataset.finishOnly=String(!draft.dirty());
    cancel.textContent=cancel.ariaLabel=cancel.title=draft.dirty()?'破棄':'終了';
    start.hidden=!!source;direct.hidden=editingHandles;
    summary.textContent=source?source.name+' ・ '+(source.copy?'複製した絵':target.selectedOptions[0]?.textContent??'移動・変形'):'移動・変形';
    subject.hidden=!source;subject.textContent=source?summary.textContent:'';
    target.hidden=!!source;
    panel.toggleAttribute('data-transform-active',!!source);
    panel.setAttribute('aria-busy',String(busy&&!streaming));
    compare.disabled=busy;
    back.hidden=forward.hidden=!undo.length&&!redo.length;
    back.disabled=!source||busy||!undo.length;forward.disabled=!source||busy||!redo.length;
    direct.disabled=!source||busy||editingOriginal;direct.textContent=liquify?'キャンバスでゆがみブラシを使う':'絵の上で位置を指定';
    flipX.hidden=flipY.hidden=usingCorners||!!mesh||liquify;
    flipX.disabled=flipY.disabled=!source||busy;
    vanishing.hidden=settings.mode!=='projective'||!source;vanishing.disabled=busy;
    bakeButton.disabled=!!source||busy;newAbove.disabled=!!source||busy;
    toggleEffect.disabled=removeEffect.disabled=!!source||busy;
    openOriginal.disabled=!source?.initial||busy;
    openOriginal.textContent=editingOriginal?'変形後の確認':'元の絵に描く';
    undoOriginal.hidden=redoOriginal.hidden=!editingOriginal;undoOriginal.disabled=busy||!originalUndo.length;redoOriginal.disabled=busy||!originalRedo.length;
    ratioLabel.hidden=!source||usingCorners||!!mesh||liquify||!!bar&&settings.mode==='affine';keepRatio.disabled=busy;
    comparison.hidden=!source||editingOriginal;snapFields.hidden=!source||editingOriginal;
    artworkKind.disabled=!source||busy;acceptAdvice.disabled=!source||busy;
    showInterpolationAdvice();
  }
  // Keep one in-flight drag and the latest pose. Canceling every frame
  // starves presentation when a worker needs longer than the input interval.
  let draggingPreview=false,latestPose:Transform|null=null,motionFrame=0;
  function refreshPreview(settingsOverride:Transform=settings){
    if(settingsOverride===settings){
      // A released pose, mode change or Undo supersedes a drag. Keep
      // the last valid image installed while its replacement is rendered.
      moving?.cancel();
      cancelAnimationFrame(motionFrame);motionFrame=0;latestPose=null;
      return renderPreview(settingsOverride,false);
    }
    latestPose=settingsOverride;
    return submitMotion();
  }
  // Start at contact. Gate the next picture on both worker readiness and
  // a browser frame, in either order. Otherwise multiple ImageBitmaps can
  // accumulate before one paint. Never gate a released pose or brush input.
  async function submitMotion(){
    if(!latestPose||motionFrame||draggingPreview)return;
    const pose=latestPose;
    latestPose=null;draggingPreview=true;
    motionFrame=requestAnimationFrame(()=>{motionFrame=0;void submitMotion();});
    try{await renderPreview(pose,true);}
    finally{draggingPreview=false;if(latestPose&&!motionFrame)void submitMotion();}
  }
  async function renderPreview(settingsOverride:Transform,interactive:boolean){
    const settings=settingsOverride;
    const current=source,id=++previewId;
    if(highQualityPreviewTimer!==null)clearTimeout(highQualityPreviewTimer);
    highQualityPreviewTimer=null;
    previewAbort?.abort();
    if(!current||editingOriginal||!current.valid()){
      if(current&&!editingOriginal)endMotion();
      current?.drawing.showArtworkPreview(null);
      preview.hidden=true;
      return;
    }
    // Switching to "before" must reveal the original immediately, not after
    // an older transform worker request finishes.
    if(compare.checked){current.drawing.showArtworkPreview(null);endMotion();}
    const controller=new AbortController();previewAbort=controller;
    try{
      const warp=meshMode(settings.mode)||settings.mode==='free'||settings.mode==='liquify';
      let native=(settings.mode==='affine'||(warp||cornerMode(settings.mode))&&!originalDraft)&&
        !compare.checked&&!current.postPaint?.length;
      const initial=!undo.length&&!originalDraft&&!current.underlay&&!!current.stage&&!interactive;
      if(initial){current.drawing.showArtworkPreview(null);if(moving||current.stage?.visible())endMotion();}
      else if(native){
        native=await showGeometry(current,settings,!interactive);
        if(id!==previewId||source!==current||controller.signal.aborted)return;
        // The canvas follows the pointer directly. Only refresh the small
        // inspector image and optional exact composite when the drag stops.
        if(interactive&&native)return;
      }
      // The inspector has fixed dimensions. Measuring the viewport here
      // would synchronously lay out the newly opened tool and all its rows.
      const size=(fast:boolean)=>{
        const rect=current.drawing.viewportRect;
        return progressiveTransformPreviewSize(current.width,current.height,
          rect.width,rect.height,window.devicePixelRatio||1,current.drawing.viewState?.zoom??0,fast);
      };
      // The inspector thumbnail must never be substituted for the canvas.
      const panelOnly=native||initial||compare.checked;
      const {width:outputWidth,height:outputHeight}=panelOnly
        ?progressiveTransformPreviewSize(current.width,current.height,320,240):size(true);
      // An interrupted commit disposes its worker. The native motion stage
      // still owns the source. Only reupload if raster fallback is needed.
      const runner=previewRunner??=createTransformPreviewRunner();
      const stencil=!panelOnly&&current.stage&&current.motionMask?.enabled?current.motionMask:null;
      const keepPose=!panelOnly&&current.stage&&!originalDraft&&!current.underlay&&!current.selection&&
        !current.postPaint?.length&&!stencil&&warp&&settings.interpolation!=='area';
      const region=keepPose&&interactive?current.stage!.motionRegion(settings,outputWidth,outputHeight):undefined;
      const pixels=await runner.run({...(region?{region}:{}),pixels:(compare.checked?undefined:originalDraft)??current.lease??current.pixels,width:current.width,height:current.height,
        settings:compare.checked?{...initialTransform,cx:settings.cx,cy:settings.cy}:interactive&&settings.interpolation==='area'?{...settings,interpolation:'bilinear'}:settings,
        selection:current.selection,outputWidth,outputHeight,
        ...(!current.underlay&&stencil?{previewMask:stencil,maskMoves:!!current.maskLink}:{}),
        ...(compare.checked?{}:current.postPaint?{postPaint:current.postPaint}:{}),
        showProtection:!compare.checked&&protectionVisible.checked},controller.signal);
      if(id!==previewId||source!==current)return;
      if(!current.valid()){
        endMotion();current.drawing.showArtworkPreview(null);
        preview.hidden=true;
        status.textContent='作品が変更されたため、古い変形候補を表示しません。';
        return;
      }
      current.underlay?.(pixels,outputWidth,outputHeight);
      if(current.underlay&&stencil)applyMotionMask(pixels,stencil,current.width,current.height,outputWidth,outputHeight);
      const image=new ImageData(pixels,region?.width??outputWidth,region?.height??outputHeight);
      if(!panelOnly)showRaster(current,image,keepPose?settings:undefined,region);
      // The inspector is refreshed from the final pose on release. During
      // the drag only the live document needs the display-sized upload.
      if(interactive)return;
      if(preview.width!==outputWidth)preview.width=outputWidth;
      if(preview.height!==outputHeight)preview.height=outputHeight;
      const context=preview.getContext('2d');
      context?.putImageData(image,0,0);
      if(context&&marks&&!compare.checked){
        context.strokeStyle='#45c8ef';context.lineWidth=1;context.setLineDash([4,4]);
        context.beginPath();
        if(marks.x.mark!==undefined){const x=marks.x.mark*outputWidth/current.width;context.moveTo(x,0);context.lineTo(x,outputHeight);}
        if(marks.y.mark!==undefined){const y=marks.y.mark*outputHeight/current.height;context.moveTo(0,y);context.lineTo(outputWidth,y);}
        context.stroke();
      }
      preview.hidden=false;
      if(!initial&&!interactive&&!compare.checked&&!controller.signal.aborted&&
         (current.compositePreview||!native||warp&&settings.interpolation==='area')){
        const quality=size(false);
        if(current.compositePreview||quality.width>outputWidth&&quality.height>=outputHeight){
          const savedSettings=settings,savedPixels=originalDraft??current.lease??current.pixels;
          const selection=current.selection,protection=protectionVisible.checked;
          highQualityPreviewTimer=window.setTimeout(()=>{
            highQualityPreviewTimer=null;
            if(id!==previewId||controller.signal.aborted||source!==current||editingOriginal||!current.valid())return;
            if(current.compositePreview){
              void current.compositePreview(savedSettings,savedPixels instanceof Uint8Array?savedPixels:savedPixels.pixels(),controller.signal).then(image=>{
                if(id!==previewId||controller.signal.aborted||source!==current||editingOriginal||!current.valid())return;
                if(current.stage)current.drawing.showMovingFrame(current.stage.showPixels(image,true));
                else{current.drawing.showArtworkPreview(image,true);endMotion();}
                status.textContent='変形後のレイヤーの重なり・マスク・合成方法を反映しました。';
              }).catch(error=>{
                if(id===previewId&&!controller.signal.aborted)
                  status.textContent='重なりの確認表示を省略しました。'+(error instanceof Error?error.message:'');
              });
              return;
            }
            void runner.run({
              pixels:savedPixels,width:current.width,height:current.height,
              settings:savedSettings,selection,
              outputWidth:quality.width,outputHeight:quality.height,
              ...(current.postPaint?{postPaint:current.postPaint}:{}),
              showProtection:protection
            },controller.signal).then(highPixels=>{
              if(id!==previewId||controller.signal.aborted||source!==current||editingOriginal||!current.valid())return;
              current.underlay?.(highPixels,quality.width,quality.height);
              showRaster(current,new ImageData(highPixels,quality.width,quality.height));
            }).catch(error=>{
              // The already visible preview is still valid. A failed
              // optional refinement must not erase it or block editing.
              if(id===previewId&&!controller.signal.aborted)
                status.textContent='変形の仮表示は軽量表示のままです。'+
                  (error instanceof Error?error.message:'');
            });
          },96);
        }
      }
    }catch(error){if(id===previewId&&!controller.signal.aborted){status.textContent=error instanceof Error?error.message:String(error);}}
  }
  compare.onchange=()=>void refreshPreview();
  toolConfirmation(cancel,'cancel');
  const original=document.createElement('details');
  const originalTitle=document.createElement('summary');originalTitle.textContent='元の絵と適用済みの変形';
  const originalActions=document.createElement('div');originalActions.className='c06-clipboard-grid';
  originalActions.append(openOriginal,undoOriginal,redoOriginal,newAbove,toggleEffect,removeEffect,bakeButton);
  original.append(originalTitle,originalActions,originalCanvas);
  const confirmation=document.createElement('div');confirmation.className='tool-confirmation-actions';
  const apply=toolConfirmation(button('確定',async()=>{
    if(!busy){await draft.finish();document.dispatchEvent(new Event('illustro:transform-finished'));}
  }),'apply');
  for(const control of [start,target,cancel,apply,back,forward,flipX,flipY,newAbove,bakeButton,openOriginal,
    toggleEffect,removeEffect,undoOriginal,redoOriginal,addPoint,positionX,positionY,lockPoint,...inputs.values()]){
    explainAccess(control,()=>{
      if(busy)return {message:'変形を反映しています'};
      if(!source)return {message:'変形する対象を選んで「変形を始める」を押してください'};
      if(control===back||control===undoOriginal)return {message:'戻せる調整がありません'};
      if(control===forward||control===redoOriginal)return {message:'やり直せる調整がありません'};
      if(control===apply)return {message:'位置や形を変えると確定できます'};
      if(control===addPoint)return {message:'制御点は36個までです'};
      if(control===positionX||control===positionY)return {message:'点の固定と配置モードを解除してください'};
      if(control===lockPoint)return {message:'「点の配置・固定」を選んでください'};
      if(control===openOriginal)return {message:'適用済みの変形があるレイヤーを選んでください'};
      return {message:draft.dirty()?'変形を適用または破棄してください':'変形を終了して対象を選び直してください'};
    });
  }
  confirmation.append(cancel,apply);
  tools.append(direct,vanishing,flipX,flipY,back,forward);
  for(const section of [controls,tools,confirmation])section.classList.add('transform-active-only');
  panel.append(summary,subject,target,start,status,controls,snapFields,cornerFields,meshFields,liquifyFields,
    tools,comparison,preview,original,confirmation);host.append(panel);
  const more=toolDetails(panel,'座標・補間・吸着',precise,snapFields,cornerFields,original);
  precise.open=true;heading.hidden=true;
  more.bar.prepend(confirmation);
  panel.addEventListener('illustro:open-layer-settings',()=>{
    // A panel can remain open while the user selects another layer.
    // Never reuse the previous layer's preview and commit callback.
    if(source&&!source.valid()&&!busy)reset('別のレイヤーを選んだため、以前の変形候補を取り消しました。');
  });
  panel.ontoggle=()=>{
    if(source&&!source.valid()&&!busy)
      reset('編集するレイヤーが変わったため、以前の変形候補を取り消しました。');
    else if(!panel.open&&!busy&&source){
      if(!draft.dirty())reset('変形を終了しました。');
    }
  };
  sync();
  return {
    dirty:()=>!!source&&draft.dirty()&&!streaming,
    isBusy:()=>busy,
    preparation:()=>preparing,
    publishing:()=>{publishing=true;computing=undefined;},
    canQueueHistory:()=>!!publication,
    publication:()=>publication,
    prepareInk:(ready:Promise<void>)=>{
      if(!(streaming&&editingHandles||settling&&source===settling&&target.value!=='boundary')||
        !source||(!publishing&&!source.valid())||!source.drawing.canReserveInk(publishing)||!publication||editingOriginal||compare.checked)return false;
      const current=source,mask=current.outline??current.selection;
      const inverse=inverseTransform(settings,current.width,current.height);
      const result=publication;
      current.drawing.holdInkForTransform(ready.then(()=>result),mask?(x,y)=>{
        const p=inverse(x+.5,y+.5);
        return p.x>=0&&p.y>=0&&p.x<mask.width&&p.y<mask.height
          ?mask.alpha[Math.floor(p.y)*mask.width+Math.floor(p.x)]!:0;
      }:undefined);
      return true;
    },
    checkTarget:()=>{
      if(busy||!source||source.valid())return false;
      session++;reset('対象が変わりました。');return true;
    },
    invalidate:()=>{session++;if(source&&!busy)reset('変形の編集を終了しました。');},
    leave:()=>{
      session++;
      quick.hidden=true;
      if(!streaming&&!settling){stopGesture();return;}
      // The pen owns the pointer immediately, but the last transform frame
      // stays visible until the new base image is installed.
      releaseGesture?.();releaseGesture=undefined;ownedGesture=null;editingHandles=false;
    },
    open:(selected:boolean,move:boolean,findWarp=false)=>{
      const reveal=()=>{
        if(!findWarp)return;
        requestAnimationFrame(()=>{
          const method=inputs.get('mode');
          const trigger=method?.nextElementSibling as HTMLElement|null;
          if(trigger?.classList.contains('workspace-choice')){
            trigger.click();
            const item=trigger.nextElementSibling?.querySelector<HTMLElement>('[role=option]:last-child');
            item?.scrollIntoView({block:'center'});item?.classList.add('locationHint');
          }else method?.focus();
        });
      };
      panel.open=true;
      if(busy)return;
      if(source?.valid()){if(move&&!editingHandles)direct.click();reveal();return;}
      target.value=selected?'selected':'layer';
      return Promise.resolve(start.onclick?.(new PointerEvent('click'))).then(()=>{
        if(move&&source?.valid()&&!editingHandles)direct.click();
        const dock=document.getElementById('rightDock');
        if(!findWarp&&source?.valid()&&editingHandles&&panel.open&&document.body.classList.contains('workspace-sheet')
          &&dock?.dataset.panel==='documentBox'&&host.dataset.activeToolPanel==='transform'){
          dock.dispatchEvent(new Event('illustro:close-dock'));
        }
        reveal();
      });
    },
  };
}
