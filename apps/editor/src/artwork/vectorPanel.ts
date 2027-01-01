import {visualChoices} from './visualChoices';
import {toolDetails} from '../ui/toolDetails';
import {toolConfirmation} from '../ui/toolConfirmation';
import '../ui/appDialogs';
import {inverseArtworkAffine,mapArtworkPoint,validateEditableArtwork,type ArtPoint,type EditablePath,type LayerId} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import {continuousVectorSession} from './continuousVector';
import {runArtwork} from './run';
import {vectorPointDrag,type VectorDragHandle} from './vectorPointDrag';
import {booleanOperandSave} from './linkedBooleans';
import {combineShapes,eraseBetweenIntersections,eraseSegment,eraseWholeStroke,insertPathWidthPoint,joinPaths,simplifyPath,smoothPath,splitPath} from './pathOperations';
import {button,labelledField,locate,numberField,paintPreview,selectField,type ArtworkActions} from './tools';

export function installVectorPanel(host:HTMLElement,api:ArtworkActions){
  const panel=document.createElement('details');panel.className='c06-clipboard-panel';panel.dataset.studioPanel=panel.dataset.toolPanel='vector';
  const title=document.createElement('summary');title.textContent='ベクター線・点の編集';
  const appearance=document.createElement('div'),coordinates=document.createElement('div'),tools=document.createElement('div');
  for(const area of [appearance,coordinates,tools])area.className='c06-clipboard-grid';
  const status=document.createElement('output');status.setAttribute('role','status');
  const preview=document.createElement('canvas');preview.hidden=true;preview.style.maxWidth='100%';
  const color=document.createElement('input');color.type='color';labelledField(appearance,'線の色',color);
  const fill=document.createElement('input');fill.type='color';fill.value='#ffb742';labelledField(appearance,'内側の色',fill);
  const filled=document.createElement('input');filled.type='checkbox';labelledField(appearance,'内側を塗る',filled);
  fill.parentElement!.hidden=true;
  filled.onchange=()=>{fill.parentElement!.hidden=!filled.checked;};
  const closed=document.createElement('input');closed.type='checkbox';labelledField(appearance,'線を閉じる',closed);
  const thickness=numberField(appearance,'線幅（px）',5,0,4096,.1);
  const lineStyle=selectField(appearance,'線の見た目',[
    ['solid','実線'],['dashed','破線'],['dotted','点線'],['pressure','筆圧で太さを変える']
  ] as const);
  lineStyle.value='pressure';
  const styles=visualChoices(lineStyle,'線の見た目',(style,control)=>{
    const dash=style==='dashed'?'8 6':style==='dotted'?'0.2 7':'none';
    control.innerHTML='<svg aria-hidden="true" viewBox="0 0 56 24">'+(style==='pressure'
      ?'<path fill="currentColor" d="M2 12Q28 4 54 12Q28 20 2 12"/>'
      :'<path d="M3 12H53" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="'+dash+'"/>')+'</svg>';
  },{pressure:'筆圧'});
  const pointIndex=numberField(coordinates,'編集する点の番号',1,1,4096);
  const pointWidth=numberField(coordinates,'この点の線幅（全体の線幅に対する%）',100,0,100,1);
  const pointX=numberField(coordinates,'点の X',0,-8192,16384,.1),pointY=numberField(coordinates,'点の Y',0,-8192,16384,.1);
  const inX=numberField(coordinates,'前の曲線ハンドル X',0,-8192,16384,.1),inY=numberField(coordinates,'前の曲線ハンドル Y',0,-8192,16384,.1);
  const outX=numberField(coordinates,'次の曲線ハンドル X',0,-8192,16384,.1),outY=numberField(coordinates,'次の曲線ハンドル Y',0,-8192,16384,.1);
  const tolerance=numberField(coordinates,'点を減らす許容幅（px）',2,.1,80,.1);
  const secondary=selectField(coordinates,'組み合わせるレイヤー',[]);
  const sourceSide=selectField(coordinates,'直す元の形',[
    ['a','1つ目の形'],['b','2つ目の形']
  ] as const);
  const hideOperands=document.createElement('input');hideOperands.type='checkbox';hideOperands.checked=true;
  labelledField(coordinates,'演算結果を作ったら元の2レイヤーを隠す（Undoで戻せます）',hideOperands);
  hideOperands.parentElement!.hidden=true;
  const combination=selectField(coordinates,'形の組み合わせ方',[
    ['union','重ね合わせる'],['intersection','重なる部分だけ'],['difference','重なる部分を引く'],['xor','重ならない部分だけ']
  ] as const);
  const outcomes=visualChoices(combination,'形の組み合わせ方',(mode,item)=>{
    const a='M24 4a13 13 0 1 0 0 20A13 13 0 0 1 24 4Z';
    const b='M24 4a13 13 0 1 1 0 20A13 13 0 0 0 24 4Z';
    const overlap='M24 4a13 13 0 0 0 0 20A13 13 0 0 0 24 4Z';
    const face=mode==='difference'?a:mode==='intersection'?overlap:mode==='xor'?a+b:a+b+overlap;
    item.innerHTML='<svg aria-hidden="true" viewBox="0 0 48 28"><path d="'+face+'" fill="currentColor"/><g fill="none" stroke="currentColor"><circle cx="15.69" cy="14" r="13"/><circle cx="32.31" cy="14" r="13"/></g></svg>';
  },{union:'合体',intersection:'共通',difference:'引く',xor:'重なり除外'});
  let path:EditablePath|null=null,editing:LayerId|undefined,previewId=0,pointDrawing:BrushSurface|null=null;
  let sourceEdit:{operands:NonNullable<EditablePath['booleanOperands']>;side:'a'|'b'}|null=null;
  let combinedSourceIds:readonly LayerId[]|null=null;
  function draft(){
    if(!path)throw Error('線を描くか、ベクターレイヤーを選んでください。');
    const picked=pointNumber();
    const fillRuns=path.fillRuns?.map(run=>picked>=run.start&&picked<run.end?{...run,color:fill.value}:run);
    return validateEditableArtwork({...path,...(fillRuns?{fillRuns}:{}),stroke:color.value,fill:filled.checked?(path.fillRuns?(path.fill??fill.value):fill.value):null,
      closed:closed.checked,width:thickness.valueAsNumber,lineStyle:lineStyle.value}) as EditablePath;
  }
  const pointNumber=()=>Math.round(pointIndex.valueAsNumber)-1;
  function syncPoint(){
    const index=Math.max(0,Math.min((path?.points.length??1)-1,pointNumber()||0));
    pointIndex.max=String(path?.points.length??1);pointIndex.value=String(index+1);
    const p=path?.points[index];
    if(!p)return;
    pointWidth.value=String(Math.round((p.pressure??1)*100));
    const paint=path?.fillRuns?.find(run=>index>=run.start&&index<run.end);
    if(paint)fill.value=paint.color;
    for(const [input,value] of [[pointX,p.x],[pointY,p.y],[inX,p.inX??p.x],[inY,p.inY??p.y],[outX,p.outX??p.x],[outY,p.outY??p.y]] as const)
      input.value=String(Math.round(value*100)/100);
    status.textContent=`${path?.points.length} 点・編集中の点 ${index+1}`;
  }
  function readPath(next:EditablePath,id?:LayerId){
    clearErasePreview();
    path=next;editing=id;combinedSourceIds=null;hideOperands.parentElement!.hidden=true;
    color.value=next.stroke;filled.checked=!!next.fill;fill.parentElement!.hidden=!filled.checked&&!next.fillRuns;if(next.fill)fill.value=next.fill;
    closed.checked=next.closed;thickness.value=String(next.width);lineStyle.value=next.lineStyle??'solid';styles.sync();
    const options=api.context()?.paths.filter(p=>p.id!==editing)??[];
    secondary.replaceChildren(...options.map(p=>new Option(p.name,p.id)));
    syncPoint();void refresh();
  }
  function changePoint(index:number,point:ArtPoint){
    clearErasePreview();
    const current=draft(),points=[...current.points];points[index]=point;
    const {booleanOperands:_oldOperands,...editable}=current;
    path={...editable,points};
    pointIndex.value=String(index+1);syncPoint();void refresh();
  }
  async function refresh(){
    const context=api.context(),request=++previewId;
    if(!context||!path)return;
    try{
      const scale=Math.min(1,260/Math.max(context.width,context.height));
      const w=Math.max(1,Math.round(context.width*scale)),h=Math.max(1,Math.round(context.height*scale));
      const candidate=draft(),operands=sourceEdit?.operands,side=sourceEdit?.side;
      const content=operands?await combineShapes(side==='a'?candidate:operands.a,side==='b'?candidate:operands.b,operands.mode,true):candidate;
      const pixels=await runArtwork({content,width:context.width,height:context.height,outputWidth:w,outputHeight:h});
      if(request===previewId)paintPreview(preview,pixels,w,h);
    }catch(error){if(request===previewId)status.textContent=error instanceof Error?error.message:String(error);}
  }
  // Render only the latest drag position. At most one preview render is in flight,
  // so rapid pointer movement cannot build an unbounded worker queue.
  type PointPreviewRequest={content:EditablePath;drawing:BrushSurface;version:number;
    replacement:LayerId|null;width:number;height:number};
  let pointPreviewRequest:PointPreviewRequest|null=null,pointPreviewRunning=false;
  let pointPreviewAbort:AbortController|null=null,pointPreviewShown=false,pointPreviewVersion=0;
  let lastDrag:Readonly<{picked:number;x:number;y:number}>|null=null;
  async function pumpPointPreview(){
    if(pointPreviewRunning)return;
    pointPreviewRunning=true;
    try{
      while(pointPreviewRequest){
        const request=pointPreviewRequest;
        pointPreviewRequest=null;
        const abort=new AbortController();pointPreviewAbort=abort;
        const scale=Math.min(1,1024/Math.max(request.width,request.height));
        const width=Math.max(1,Math.round(request.width*scale));
        const height=Math.max(1,Math.round(request.height*scale));
        try{
          const pixels=await runArtwork({content:request.content,width:request.width,height:request.height,
            outputWidth:width,outputHeight:height},{signal:abort.signal,priority:'interactive'});
          if(!abort.signal.aborted&&request.version===pointPreviewVersion&&pointDrawing===request.drawing){
            request.drawing.showArtworkPreview(new ImageData(pixels,width,height),false,request.replacement);
            pointPreviewShown=true;
          }
        }catch(error){
          if(!abort.signal.aborted&&request.version===pointPreviewVersion&&pointDrawing===request.drawing)
            status.textContent=error instanceof Error?error.message:String(error);
        }finally{
          if(pointPreviewAbort===abort)pointPreviewAbort=null;
        }
      }
    }finally{pointPreviewRunning=false;}
  }
  function previewPointDrag(current:EditablePath,picked:number,anchorCount:number,
    handles:readonly VectorDragHandle[],position:ArtPoint,drawing:BrushSurface,width:number,height:number){
    if(lastDrag&&lastDrag.picked===picked&&lastDrag.x===position.x&&lastDrag.y===position.y)return;
    lastDrag={picked,x:position.x,y:position.y};
    try{
      const content=vectorPointDrag(current,picked,anchorCount,handles,position);
      pointPreviewRequest={content,drawing,width,height,replacement:editing??null,version:++pointPreviewVersion};
      void pumpPointPreview();
    }catch(error){status.textContent=error instanceof Error?error.message:String(error);}
  }
  function clearPointPreview(){
    pointPreviewVersion++;pointPreviewRequest=null;lastDrag=null;
    pointPreviewAbort?.abort();pointPreviewAbort=null;
    if(pointPreviewShown)pointDrawing?.showArtworkPreview(null);
    pointPreviewShown=false;
  }
  let stopDrawing:(()=>void)|null=null;
  const stopPoints=()=>{
    stopDrawing?.();stopDrawing=null;
    clearPointPreview();clearErasePreview();
    pointDrawing?.setCanvasEditGesture(null);pointDrawing=null;
  };
  // Escape cancels a drag inside BrushSurface without ending point-edit mode.
  // Clear its asynchronous artwork overlay too, or a stale curve can remain.
  window.addEventListener('keydown',event=>{
    if(event.key==='Escape'){
      if(pointDrawing)clearPointPreview();
      clearErasePreview();
    }
  });
  const closePath=(current:EditablePath)=>current.points.some(p=>p.move||p.close);
  const otherPath=()=>{
    const other=api.context()?.paths.find(layer=>layer.id===secondary.value)?.content;
    if(other?.kind!=='path')throw Error('組み合わせるベクターレイヤーを選んでください。');
    return other;
  };
  type ErasePreview={drawing:BrushSurface;id:LayerId|undefined;remaining:EditablePath|null};
  let erasePreview:ErasePreview|null=null,eraseVersion=0;
  const eraseControls=document.createElement('div');eraseControls.className='box-actions';eraseControls.hidden=true;
  const clearErasePreview=()=>{
    eraseVersion++;
    erasePreview?.drawing.showArtworkPreview(null);
    erasePreview=null;eraseControls.hidden=true;
  };
  function startErasePreview(mode:'segment'|'whole'|'intersection'){
    const context=api.context(),current=draft(),id=editing;
    if(!context)throw Error('作品を開いてください。');
    const other=mode==='intersection'?otherPath():null;
    stopPoints();
    status.textContent='消したい位置をタップしてください。赤で消える範囲を表示します。';
    stopDrawing=locate(context.drawing,async points=>{
      const version=++eraseVersion;
      try{
        const position=points[0]!;
        const remaining=mode==='whole'?eraseWholeStroke(current,position):
          other?eraseBetweenIntersections(current,other,position):eraseSegment(current,position);
        const scale=Math.min(1,1024/Math.max(context.width,context.height));
        const width=Math.max(1,Math.round(context.width*scale)),height=Math.max(1,Math.round(context.height*scale));
        const render=(content:EditablePath)=>runArtwork({content,width:context.width,height:context.height,
          outputWidth:width,outputHeight:height});
        const [before,after]=await Promise.all([render(current),remaining?render(remaining):null]);
        if(version!==eraseVersion||!panel.open||api.context()?.drawing!==context.drawing)return;
        const highlighted=new ImageData(width,height);
        for(let i=0;i<before.length;i+=4){
          const removed=before[i+3]!-(after?.[i+3]??0);
          if(removed>0){
            highlighted.data[i]=255;highlighted.data[i+1]=40;highlighted.data[i+2]=65;
            highlighted.data[i+3]=Math.min(255,80+removed*2);
          }
        }
        context.drawing.showArtworkPreview(highlighted);
        erasePreview={drawing:context.drawing,id,remaining};eraseControls.hidden=false;
        status.textContent=remaining?'赤い範囲を消去します。':'赤い線が最後の線です。消去を確定するとレイヤーも削除します。';
      }catch(error){if(version===eraseVersion)status.textContent=error instanceof Error?error.message:String(error);}
    });
  }
  eraseControls.append(
    button('赤い範囲を消す',async()=>{
      const candidate=erasePreview;
      if(!candidate||candidate.drawing!==api.context()?.drawing||candidate.id!==editing)throw Error('対象の作品や線が変わりました。');
      clearErasePreview();
      if(candidate.remaining){
        readPath(candidate.remaining,editing);
        status.textContent='消去候補を反映しました。「作品に反映」で保存できます。';
      }else{
        if(candidate.id){if(!api.remove)throw Error('レイヤーを削除できません。');await api.remove(candidate.id);}
        path=null;editing=undefined;sourceEdit=null;combinedSourceIds=null;
        previewId++;preview.hidden=true;hideOperands.parentElement!.hidden=true;
        status.textContent='線を消しました。';
      }
    },status),
    button('消去を取り消す',()=>{clearErasePreview();status.textContent='消去を取り消しました。';},status)
  );
  function startDrawing(newLayer:boolean){
    const context=api.context();if(!context)throw Error('作品を開いてください。');
    stopPoints();sourceEdit=null;
    context.drawing.setSelectionMode(false);context.drawing.setEyedropper(false);context.drawing.panTool=false;
    const session=continuousVectorSession(api,newLayer,(content,id)=>{
      readPath(content,id);status.textContent='線を保存しました。続けて描けます。';
    });
    const release=locate(context.drawing,points=>{
      if(points.length<2)return;
      const latest=api.context();if(!latest){stopPoints();return;}
      const stroke:EditablePath={kind:'path',shape:'freehand',points:[...points],closed:false,
        stroke:latest.color,fill:null,width:thickness.valueAsNumber,lineStyle:lineStyle.value as NonNullable<EditablePath['lineStyle']>};
      status.textContent='線を作品に反映しています…';
      try{void session.append(stroke).catch(error=>{
        release();status.textContent=error instanceof Error?error.message:String(error);
      });}catch(error){release();status.textContent=error instanceof Error?error.message:String(error);}
    },{continuous:true,end:()=>session.stop()});
    stopDrawing=release;
    status.textContent='続けて線を描けます。1本ごとに保存します。終了ボタン・道具切替・Escapeで終了します。';
  }
  function toolGroup(label:string){
    const group=document.createElement('fieldset');group.className='c06-clipboard-grid fill-field-group';
    const legend=document.createElement('legend');legend.textContent=label;group.append(legend);
    return group;
  }
  tools.append(
    button('全体の塗りをこの色にそろえる',()=>{
      const current=draft(),{fillRuns:_colors,...uniform}=current;
      readPath({...uniform,fill:filled.checked?fill.value:null},editing);
      status.textContent='すべての輪郭の塗り色をそろえました。「作品に反映」で保存できます。';
    },status),
    button('選んだレイヤーに連続して描く',()=>startDrawing(false),status),
    button('新しいレイヤーに連続して描く',()=>startDrawing(true),status),
    button('連続作画を終了',()=>{stopPoints();status.textContent='連続作画を終了しました。';},status),
  );
  const pointTools=toolGroup('点・曲線の編集');
  pointTools.append(
    button('選んだベクターを編集',()=>{
      const context=api.context(),layer=context?.selected;
      if(layer?.content?.kind!=='path')throw Error('ベクター線や図形のレイヤーを選んでください。');
      stopPoints();sourceEdit=null;pointIndex.value='1';readPath(layer.content,layer.id);
    },status),
    button('絵の上で点・曲線ハンドルを動かす',()=>{
      const context=api.context(),current=draft();
      if(!context)throw Error('作品を開いてください。');
      if(current.points.length>180)throw Error('点が多いので、「点を減らす」か番号指定で編集してください。');
      const anchors=current.points.map(point=>({x:point.x,y:point.y}));
      const handles:VectorDragHandle[]=[];
      const points=[...anchors],edges:Array<readonly [number,number]>=[];
      for(let i=1;i<anchors.length;i++)if(!current.points[i]?.move&&!current.points[i-1]?.close)edges.push([i-1,i]);
      if(current.closed)edges.push([anchors.length-1,0]);
      current.points.forEach((point,index)=>{
        if(point.inX!==undefined&&point.inY!==undefined){
          edges.push([index,points.length]);points.push({x:point.inX,y:point.inY});
          handles.push({index,kind:'in'});
        }
        if(point.outX!==undefined&&point.outY!==undefined){
          edges.push([index,points.length]);points.push({x:point.outX,y:point.outY});
          handles.push({index,kind:'out'});
        }
      });
      stopPoints();pointDrawing=context.drawing;
      status.textContent='点やハンドルをドラッグしてください。曲線の変更をキャンバスに仮表示します（大きな作品では縮小表示）。';
      pointDrawing.setCanvasEditGesture({path:false,width:2,color:'#ffb742',complete:()=>{},
        pointEdit:{points:points.map(p=>mapArtworkPoint(p,current.transform)),edges,closed:false,
          preview:(picked,position)=>previewPointDrag(current,picked,anchors.length,handles,position,
            context.drawing,context.width,context.height),
          commit:(picked,position)=>{
            stopPoints();
            const updated=vectorPointDrag(current,picked,anchors.length,handles,position);
            const index=picked<anchors.length?picked:handles[picked-anchors.length]!.index;
            changePoint(index,updated.points[index]!);
          }}});
    },status),
    button('選んだ点に曲線ハンドルを付ける',()=>{
      const current=draft(),index=pointNumber(),point=current.points[index];
      if(!point||current.shape==='rectangle'||current.shape==='ellipse')throw Error('線の点を選んでください。');
      const before=current.points[index-1]??point,after=current.points[index+1]??point;
      const dx=(after.x-before.x)/6,dy=(after.y-before.y)/6;
      changePoint(index,{...point,inX:point.inX??point.x-dx,inY:point.inY??point.y-dy,
        outX:point.outX??point.x+dx,outY:point.outY??point.y+dy});
      status.textContent='曲線ハンドルを追加しました。絵の上で直接動かせます。';
    },status),
    button('この点の線幅を変更',()=>{
      const current=draft(),index=pointNumber(),point=current.points[index];
      if(!point||current.shape==='rectangle'||current.shape==='ellipse'||!pointWidth.validity.valid)
        throw Error('線の点を選び、線幅を0〜100%で指定してください。');
      lineStyle.value='pressure';styles.sync();
      changePoint(index,{...point,pressure:pointWidth.valueAsNumber/100});
    },status),
    button('選んだ点の幅を絵の上で調整',()=>{
      const current=draft(),index=pointNumber(),anchor=current.points[index],context=api.context();
      if(!anchor||!context||!current.width||current.shape==='rectangle'||current.shape==='ellipse')
        throw Error('幅のある線の点を選んでください。');
      stopPoints();
      const {drawing,width,height}=context;
      const span=Math.max(current.width/2,48/(drawing.viewState?.zoom??1));
      const offset=16/(drawing.viewState?.zoom??1);
      const inverse=current.transform?inverseArtworkAffine(current.transform):undefined;
      const update=(position:ArtPoint)=>{
        const local=mapArtworkPoint(position,inverse);
        const pressure=Math.max(0,Math.min(1,(Math.hypot(local.x-anchor.x,local.y-anchor.y)-offset)/span));
        const points=[...current.points];points[index]={...anchor,pressure};
        const {booleanOperands:_operands,...editable}=current;
        return {...editable,points,lineStyle:'pressure' as const};
      };
      pointDrawing=drawing;
      drawing.setSelectionMode(false);drawing.setEyedropper(false);drawing.panTool=false;
      const handle={x:anchor.x,y:anchor.y-offset-span*(anchor.pressure??1)};
      stopDrawing=drawing.setCanvasEditGesture({path:false,width:2,color:'#ffb742',complete:()=>{},
        pointEdit:{points:[anchor,handle].map(point=>mapArtworkPoint(point,current.transform)),
          edges:[[0,1]],fixed:[true,false],
          preview:(_index,position)=>{
            pointPreviewRequest={content:update(position),drawing,width,height,replacement:editing??null,version:++pointPreviewVersion};
            void pumpPointPreview();
          },
          commit:(_index,position)=>{
            clearPointPreview();readPath(update(position),editing);
            status.textContent='幅を変更しました。「作品に反映」で保存できます。';
          }}});
      status.textContent='線の点から離れた丸を動かすと幅が変わります。';
    },status),
    button('点と曲線ハンドルを更新',()=>{
      const current=draft(),index=pointNumber(),previous=current.points[index];
      if(!previous)throw Error('編集する点の番号を確認してください。');
      const next={...previous,x:pointX.valueAsNumber,y:pointY.valueAsNumber,
        inX:inX.valueAsNumber,inY:inY.valueAsNumber,outX:outX.valueAsNumber,outY:outY.valueAsNumber};
      validateEditableArtwork({...current,points:[next,next]});
      changePoint(index,next);
    },status),
    button('選んだ点を角にする',()=>{
      const current=draft(),index=pointNumber(),p=current.points[index];
      if(!p)throw Error('編集する点を選んでください。');
      changePoint(index,{x:p.x,y:p.y,...(p.move?{move:true}:{}),...(p.close?{close:true}:{})});
    },status),
    button('次の点との間に点を足す',()=>{
      const current=draft(),index=pointNumber(),a=current.points[index],b=current.points[index+1];
      if(!a||!b||closePath(current))throw Error('最後の点の手前を選んでください。');
      const points=[...current.points];points.splice(index+1,0,{x:(a.x+b.x)/2,y:(a.y+b.y)/2});
      readPath({...current,points},editing);
    },status),
    button('選んだ点を外す',()=>{
      const current=draft();
      if(current.points.length<=2||closePath(current))throw Error('この線の点はこれ以上外せません。');
      readPath({...current,points:current.points.filter((_,i)=>i!==pointNumber())},editing);
    },status),
    button('線の途中に幅の点を追加',()=>{
      const current=draft(),context=api.context();
      if(!context||!pointWidth.validity.valid)throw Error('作品を開き、線幅を0〜100%で指定してください。');
      const pressure=pointWidth.valueAsNumber/100;
      stopPoints();
      status.textContent='幅を変えたい線の途中をタップしてください。';
      stopDrawing=locate(context.drawing,points=>{
        try{
          const result=insertPathWidthPoint(current,points[0]!,pressure);
          pointIndex.value=String(result.index+1);readPath(result.path,editing);
          status.textContent='幅の点を設定しました。「作品に反映」で保存できます。';
        }catch(error){status.textContent=error instanceof Error?error.message:String(error);}
      });
    },status),
  );
  const intersectionTools=toolGroup('線・交点の整理');
  intersectionTools.append(
    button('線の区間を消す',()=>startErasePreview('segment'),status),
    button('線をまるごと消す',()=>startErasePreview('whole'),status),
    button('点を減らす',()=>{
      const current=draft();
      if(closePath(current)||current.shape==='bezier')throw Error('複雑な輪郭や曲線は点番号で編集してください。');
      const points=simplifyPath(current.points,Math.max(.1,tolerance.valueAsNumber));
      if(current.closed&&points.length<3)throw Error('閉じた形を保つには許容幅を下げてください。');
      readPath({...current,points},editing);
    },status),
    button('曲線をなめらかにする',()=>{
      const current=draft();
      if(closePath(current)||current.shape==='rectangle'||current.shape==='ellipse')throw Error('通常の線または折れ線を選んでください。');
      readPath({...current,shape:'bezier',points:smoothPath(current.points,current.closed,1)},editing);
    },status),
    button('選んだ点で線を分ける',()=>readPath(splitPath(draft(),pointNumber()),editing),status),
    button('別の線と端をつなぐ',()=>{
      readPath(joinPaths(draft(),otherPath()));
      status.textContent='つないだ線を新しいベクターレイヤーに作ります。';
    },status),
    button('交点まで消す',()=>startErasePreview('intersection'),status),
  );
  const shapeTools=toolGroup('形を組み合わせる');
  shapeTools.append(outcomes.row);
  shapeTools.append(
    button('演算前の形を直す',()=>{
      const current=draft(),operands=current.booleanOperands;
      if(!operands)throw Error('図形を組み合わせて作ったレイヤーを編集してください。');
      const side=sourceSide.value as 'a'|'b';
      sourceEdit={operands,side};
      readPath(operands[side],editing);
      status.textContent='元の形を編集すると演算候補も更新します。「作品に反映」でまとめて保存します。';
    },status),
    button('元の形から演算を更新',async()=>{
      if(!sourceEdit)throw Error('先に「演算前の形を直す」を選んでください。');
      await refresh();
      status.textContent='演算候補を更新しました。「作品に反映」で元の形と結果をまとめて保存します。';
    },status),
    button('2つの形を組み合わせる',async()=>{
      const originalId=editing,otherId=secondary.value as LayerId;
      let result=await combineShapes(draft(),otherPath(),combination.value as 'union'|'intersection'|'difference'|'xor');
      if(originalId&&otherId&&originalId!==otherId)
        result={...result,booleanOperands:{...result.booleanOperands!,sourceLayerIds:[originalId,otherId]}};
      sourceEdit=null;readPath(result);
      if(originalId&&otherId&&originalId!==otherId){
        combinedSourceIds=[originalId,otherId];hideOperands.parentElement!.hidden=false;
        status.textContent='新しい図形を保存するとき、元の2レイヤーを同時に隠せます。Undoは1回です。';
      }else status.textContent='演算結果を新しいレイヤーに作ります。元の形はそのまま残ります。';
    },status),
  );
  const confirmation=document.createElement('div');confirmation.className='tool-confirmation-actions';
  confirmation.append(
    toolConfirmation(button('作品に反映',async()=>{
      const context=api.context(),candidate=draft();
      const request=sourceEdit?await booleanOperandSave(sourceEdit.operands,sourceEdit.side,candidate,editing,
        context?.paths.flatMap(entry=>entry.content.kind==='path'?[{id:entry.id,content:entry.content}]:[])??[]):{content:candidate,id:editing,sourceOf:undefined};
      stopPoints();await api.save(request.content,'ベクター線',request.id,undefined,
        hideOperands.checked?combinedSourceIds??undefined:undefined,'vector',request.sourceOf);
      sourceEdit=null;
      if(request.sourceOf){
        const result=api.context()?.selected;
        if(result?.content?.kind==='path')readPath(result.content,result.id);
      }
      combinedSourceIds=null;hideOperands.parentElement!.hidden=true;
      status.textContent='ベクター線を保存しました。';
    },status),'apply'),
    toolConfirmation(button('候補を取り消す',()=>{
      stopPoints();sourceEdit=null;path=null;editing=undefined;combinedSourceIds=null;
      hideOperands.parentElement!.hidden=true;previewId++;preview.hidden=true;status.textContent='候補を取り消しました。';
    },status),'cancel')
  );
  pointIndex.onchange=()=>{clearErasePreview();syncPoint();};
  appearance.onchange=()=>{clearErasePreview();if(path)path=draft();void refresh();};
  panel.ontoggle=()=>{if(!panel.open)stopPoints();};
  panel.append(title,tools,appearance,coordinates,pointTools,intersectionTools,eraseControls,shapeTools,preview,status,confirmation);host.append(panel);
  const [uniform,draw,create,end]=Array.from(tools.children);
  draw!.textContent='選択層に描く';create!.textContent='新規層に描く';end!.textContent='描画を終了';
  const [edit,move]=Array.from(pointTools.querySelectorAll('button'));
  edit!.textContent='選択層を編集';move!.textContent='点を動かす';
  tools.prepend(edit!,move!);
  const more=toolDetails(panel,'点・曲線・図形演算',uniform!,coordinates,pointTools,intersectionTools,shapeTools);
  confirmation.firstElementChild!.textContent='確定';confirmation.lastElementChild!.textContent='取消';
  more.bar.prepend(...Array.from(confirmation.children));confirmation.remove();
}
