import {prepareWetWorker} from './run';
import type {LivePen} from './live';
import {wetTrial} from './trial';
import {wetPresets} from './presets';
import {toolDetails} from '../ui/toolDetails';
import {toolConfirmation} from '../ui/toolConfirmation';
import {button,labelledField,numberField,selectField} from '../artwork/tools';
import type {BrushSurface} from '../brushSurface';
import type {PortableSectionInput} from '../persistence/format';
import {defaultWet,needsSource,type Point,type WetMode,type WetSettings} from './paint';

const sectionId='round2.wet-brush',sectionType='illustro.wet-brush.v1';

export const wetModes=[
  ['smudge','色を引きずる'],['blur','筆でぼかす'],['mix','色を足して混ぜる'],
  ['water','水彩風'],['oil','厚塗り風'],['pastel','パステル風'],
  ['clone','クローン'],['heal','修復ブラシ'],['patch','範囲パッチ'],
] as const satisfies readonly (readonly [WetMode,string])[];
export type WetStroke=Readonly<{
  recipe?:string;
  settings:WetSettings;source:Point|null;reference:'active'|'merged'|'layer';separate:boolean;
  offset:Point;points:readonly Point[];selectedPatch?:boolean;signal:AbortSignal;documentId:string;sourceLayerId:string|null;targetLayerId:string;targetRevision:string;selectionKey:unknown;
}>;

export function installWetTools(host:HTMLElement,api:{
  trialInput:()=>import('./sample').TrialInput;
  current:()=>{drawing:BrushSurface;documentId:string;layerId:string;layerName:string;revisionId:string;selectionKey:unknown}|null;
  sources:()=>readonly {id:string;name:string}[];
  activate:(start:()=>void)=>void;hasSelection:()=>boolean;color:()=>readonly number[];draw:(stroke:WetStroke)=>Promise<boolean>;begin:(stroke:WetStroke)=>LivePen;left:()=>void;onContext?:()=>void;onBrushControls?:()=>void;
}){
  const panel=document.createElement('details');
  panel.className='c06-clipboard-panel';panel.dataset.toolPanel='smudge';
  const summary=document.createElement('summary');summary.textContent='混色・水彩・修復';
  const options=document.createElement('div');options.className='c06-clipboard-grid';
  const mode=selectField(options,'筆の作用',wetModes);
  const reference=selectField(options,'参照元',[['active','描画先のレイヤー'],['merged','見えている絵の全体'],['layer','指定したレイヤー']]);
  const sourceLayer=selectField(options,'採取するレイヤー',[]);
  const size=numberField(options,'直径（px）',defaultWet.size,1,256);
  const strength=numberField(options,'強さ（%）',65,1,100);
  const advanced=document.createElement('details'),advancedTitle=document.createElement('summary');
  advancedTitle.textContent='顔料・にじみ・紙';
  const fine=document.createElement('div');fine.className='c06-clipboard-grid';
  const pigment=numberField(options,'顔料量・足す色の量（%）',45,0,100);
  const water=numberField(options,'水量（%）',50,0,100);
  const diffusion=numberField(fine,'にじみ（%）',40,0,100);
  const edge=numberField(fine,'水彩のふち・パッチの硬さ（%）',35,0,100);
  const grain=numberField(fine,'粒状感（%）',25,0,100);
  const paperScale=numberField(fine,'紙目の大きさ（px）',3,1,32);
  const absorb=numberField(fine,'紙の吸収・かすれ（%）',45,0,100);
  const thickness=numberField(fine,'厚塗りの明るい盛り上がり（%）',50,0,100);
  const waterInput=numberField(fine,'筆圧による水量の変化（%）',0,-100,100);
  const pigmentInput=numberField(fine,'筆圧による顔料量の変化（%）',0,-100,100);
  const waterSpeed=numberField(fine,'速さによる水量の変化（%）',0,-100,100);
  const pigmentSpeed=numberField(fine,'速さによる顔料量の変化（%）',0,-100,100);
  const pickup=numberField(fine,'下の色を拾う量（%）',30,0,100);
  const retention=numberField(fine,'拾った色の保持（%）',50,0,100);
  const load=numberField(fine,'絵の具の持ち（%）',100,0,100);
  const flat=numberField(fine,'筆の平たさ（%）',0,0,100);
  const fibres=numberField(fine,'毛束の強さ（%）',0,0,100);
  const dynamicsHint=document.createElement('small');
  dynamicsHint.textContent='0で固定。正の値は強く・速く描くほど増え、負の値は減ります。';
  fine.append(dynamicsHint);
  advanced.append(advancedTitle,fine);
  const separate=document.createElement('input');separate.type='checkbox';
  labelledField(options,'新しいレイヤーに結果を置く',separate);
  const aligned=document.createElement('input');aligned.type='checkbox';aligned.checked=true;
  labelledField(options,'次の一筆にも採取元との位置関係を保つ',aligned);
  const selectedPatch=document.createElement('input');selectedPatch.type='checkbox';
  labelledField(options,'選択中の形を採取し、ドラッグの終点へコピー',selectedPatch);
  const transfer=()=>selected()==='patch'&&selectedPatch.checked;
  const status=document.createElement('output');status.setAttribute('role','status');
  const target=document.createElement('p');target.setAttribute('role','status');
  let anchor:{point:Point;documentId:string;layerId:string;layerName:string}|null=null,offset:Point|null=null;
  let cancelDrawing:(()=>void)|null=null,pending:AbortController|null=null,revision=0;
  const fields=[size,strength,pigment,diffusion,edge,grain,paperScale,absorb,thickness,water,waterInput,pigmentInput,waterSpeed,pigmentSpeed,pickup,retention,load,flat,fibres];
  const key='illustro.round2.wet.v1';
  function restorePreferences(raw:string|null){
    const saved=JSON.parse(raw??'null');
    if(!saved||!wetModes.some(([id])=>id===saved.mode)||!Array.isArray(saved.values))return;
    mode.value=saved.mode;
    fields.forEach((field,i)=>{
      const value=saved.values[i];
      if(Number.isInteger(value)&&value>=Number(field.min)&&value<=Number(field.max))field.value=String(value);
    });
    reference.value=saved.reference==='merged'?'merged':saved.reference==='layer'?'layer':'active';
    separate.checked=saved.separate===true;aligned.checked=saved.aligned!==false;selectedPatch.checked=saved.selectedPatch===true;
  }
  const snapshot=()=>JSON.stringify({mode:mode.value,reference:reference.value,values:fields.map(f=>f.valueAsNumber),
    aligned:aligned.checked,separate:separate.checked,selectedPatch:selectedPatch.checked});
  try{restorePreferences(localStorage.getItem(key));}catch{/* defaults remain usable */}
  const selected=()=>mode.value as WetMode;
  function settings():WetSettings{
    if(fields.some(field=>!field.validity.valid||!field.value))throw Error('筆の設定を範囲内で指定してください。');
    return {pickup:pickup.valueAsNumber/100,retention:retention.valueAsNumber/100,load:load.valueAsNumber/100,flat:flat.valueAsNumber/100,fibres:fibres.valueAsNumber/100,mode:selected(),size:size.valueAsNumber,strength:strength.valueAsNumber/100,pigment:pigment.valueAsNumber/100,
      diffusion:diffusion.valueAsNumber/100,edge:edge.valueAsNumber/100,grain:grain.valueAsNumber/100,
      paperScale:paperScale.valueAsNumber,absorb:absorb.valueAsNumber/100,thickness:thickness.valueAsNumber/100,water:water.valueAsNumber/100,waterInput:waterInput.valueAsNumber/100,waterSpeed:waterSpeed.valueAsNumber/100,
      pigmentInput:pigmentInput.valueAsNumber/100,pigmentSpeed:pigmentSpeed.valueAsNumber/100,color:api.color()};
  }
  let suspendedLayer=false;
  function describe(){
    const context=api.current();
    if(anchor&&anchor.documentId!==context?.documentId){anchor=null;offset=null;}
    const sourceId=sourceLayer.value,sources=api.sources();
    if(anchor&&reference.value!=='merged'&&!sources.some(item=>item.id===anchor?.layerId)){anchor=null;offset=null;}
    sourceLayer.replaceChildren(new Option('選択してください',''),...sources.map(item=>new Option(item.name,item.id)));
    sourceLayer.value=sourceId&&[...sourceLayer.options].some(o=>o.value===sourceId)?sourceId:'';
    const allowsLayer=needsSource(selected());
    const layerOption=reference.querySelector<HTMLOptionElement>('option[value="layer"]');
    if(layerOption)layerOption.hidden=layerOption.disabled=!allowsLayer;
    if(!allowsLayer&&reference.value==='layer'){suspendedLayer=true;reference.value='active';}
    else if(allowsLayer&&suspendedLayer){reference.value='layer';suspendedLayer=false;}
    separate.parentElement!.hidden=separate.disabled=reference.value==='merged';
    sourceLayer.parentElement!.hidden=reference.value!=='layer'||!allowsLayer;
    const ref=reference.value==='merged'?'表示中の全レイヤー':reference.value==='layer'?sourceLayer.selectedOptions[0]?.textContent??'なし':anchor?.layerName??context?.layerName??'なし';
    const paintMode=selected(),repair=needsSource(paintMode);
    panel.toggleAttribute('data-repair',repair);
    advanced.hidden=repair;trial.root.hidden=repair;
    if(repair&&edge.parentElement!.parentElement!==options)options.append(edge.parentElement!);
    else if(!repair&&edge.parentElement!.parentElement!==fine)fine.prepend(edge.parentElement!);
    edge.parentElement!.hidden=!repair&&paintMode!=='water';
    diffusion.parentElement!.hidden=paintMode!=='water'&&paintMode!=='blur';
    thickness.parentElement!.hidden=paintMode!=='oil';
    for(const field of [grain,paperScale,absorb])field.parentElement!.hidden=!['water','oil','pastel'].includes(paintMode);
    for(const field of [pickup,retention])field.parentElement!.hidden=paintMode==='blur';
    load.parentElement!.hidden=!['water','oil','pastel','mix'].includes(paintMode);
    if(edge.parentElement!.firstChild?.nodeType===Node.TEXT_NODE)edge.parentElement!.firstChild.textContent=repair?'境界の硬さ（%）':'水彩のふち（%）';
    target.textContent='参照 '+ref+' ／ 描画先 '+(reference.value==='merged'?'専用レイヤー':separate.checked?'新規レイヤー':context?.layerName??'なし')+
      (anchor&&needsSource(paintMode)?' ／ 採取点 '+Math.floor(anchor.point.x)+', '+Math.floor(anchor.point.y):'')+
      (paintMode==='smudge'||paintMode==='blur'?' ／ 既存の色だけ':paintMode==='mix'?' ／ 描画色を足す':'');
    aligned.parentElement!.hidden=!needsSource(selected());
    for(const control of [water,waterInput,waterSpeed])control.parentElement!.hidden=selected()!=='water';
    for(const control of [pigmentInput,pigmentSpeed])control.parentElement!.hidden=!['water','mix','oil','pastel'].includes(selected());
    pigment.parentElement!.hidden=!['water','mix','oil','pastel'].includes(selected());
    sourceButton.hidden=!needsSource(selected())||transfer();
    stop.hidden=!repair;
    selectedPatch.parentElement!.hidden=selected()!=='patch';
    if(transfer())target.textContent+=' ／ 選択範囲の形を採取';
    api.onContext?.();
  }
  function leave(){
    revision++;pending?.abort();pending=null;panel.ariaBusy="false";
    const cancel=cancelDrawing;cancelDrawing=null;cancel?.();
  }
  function arm(pick=false){
    const context=api.current();if(!context){status.textContent='作品を開いてください。';return;}
    const token=++revision;
    const old=cancelDrawing;cancelDrawing=null;old?.();
    const brush=selected(),repair=needsSource(brush);
    describe();
    if(transfer()&&!api.hasSelection()){
      status.textContent='先に移したい形を選択してください。';
      return;
    }
    if(repair&&reference.value==='layer'&&!sourceLayer.value){status.textContent='採取するレイヤーを選んでください。';return;}
    if(repair&&!anchor&&!pick&&!transfer()){
      status.textContent='「修復元を指定」を押して、キャンバス上で採取元を選んでください。';
      return;
    }
    const current=()=>revision===token&&api.current()?.drawing===context.drawing;
    let live:{pen:LivePen;controller:AbortController;count:number}|null=null;
    let rejected=false;
    const clear=()=>{live?.controller.abort();live=null;rejected=false;};
    if(!repair&&!pick)prepareWetWorker();
    const request=(points:readonly Point[],signal:AbortSignal):WetStroke|null=>{
      const first=points[0],next=api.current();
      if(!first||!next||next.documentId!==context.documentId)return null;
      const tail=points.at(-1)!;
      const origin=brush==='patch'?{x:Math.min(first.x,tail.x),y:Math.min(first.y,tail.y)}:first;
      const delta=anchor&&(offset&&aligned.checked?offset:{x:anchor.point.x-origin.x,y:anchor.point.y-origin.y});
      return {recipe,settings:settings(),source:anchor?.point??null,reference:reference.value==='merged'?'merged':reference.value==='layer'?'layer':'active',
        sourceLayerId:repair&&!transfer()?anchor?.layerId??null:reference.value==='layer'?sourceLayer.value||null:next.layerId,selectedPatch:transfer(),separate:separate.checked,
        offset:delta??{x:0,y:0},points,signal,documentId:next.documentId,targetLayerId:next.layerId,targetRevision:next.revisionId,selectionKey:next.selectionKey};
    };
    const feed=(points:readonly Point[])=>{
      if(rejected||repair||pick||!points.length)return;
      try{
        if(!live){
          const controller=new AbortController(),job=request([points[0]!],controller.signal);
          if(!job)return;
          live={pen:api.begin(job),controller,count:0};
        }
        if(live.count<points.length){
          live.pen.append(points.slice(live.count));live.count=points.length;
        }
      }catch(error){
        clear();rejected=true;status.textContent=error instanceof Error?error.message:String(error);
      }
    };
    status.textContent=pick?'キャンバスで採取する位置を選んでください。':brush==='patch'?(transfer()?'貼り付ける場所までドラッグしてください。':'貼り付け先の対角線をドラッグしてください。'):'';
    cancelDrawing=context.drawing.setCanvasEditGesture({
      continuous:true,paintInput:!repair&&!pick,path:false,width:pick||brush==='patch'?2:Math.max(1,size.valueAsNumber),color:'#2a8cc8',
      referencePoint:()=>repair&&!pick&&anchor?.documentId===context.documentId?anchor.point:null,
      cancel:clear,
      end:()=>{clear();if(current()){pending?.abort();pending=null;panel.ariaBusy="false";cancelDrawing=null;api.left();}},
      update:feed,
      complete:points=>{
        if(!repair&&!pick){
          feed(points);
          const finished=live;live=null;rejected=false;
          if(finished){
            api.onContext?.();
            void finished.pen.finish().catch(error=>{
              if(!finished.controller.signal.aborted)status.textContent=error instanceof Error?error.message:String(error);
            }).finally(()=>api.onContext?.());
          }
          return;
        }
        clear();
        const first=points[0];
        const next=api.current();
        if(!first||!next||next.documentId!==context.documentId||pending)return;
        if(pick){
          const picked=reference.value==='layer'?api.sources().find(item=>item.id===sourceLayer.value):{id:next.layerId,name:next.layerName};
          if(!picked){status.textContent='採取元のレイヤーを選び直してください。';return;}
          anchor={point:first,documentId:next.documentId,layerId:picked.id,layerName:picked.name};
          offset=null;arm();return;
        }
        const controller=new AbortController();
        let job:WetStroke|null;
        try{job=request(points,controller.signal);}catch(error){status.textContent=(error as Error).message;return;}
        if(!job)return;
        pending=controller;panel.ariaBusy="true";api.onContext?.();
        status.textContent='画素を処理しています…';
        void api.draw(job)
          .then(changed=>{
            if(!current())return;
            if(changed&&repair&&aligned.checked)offset=job.offset;
            status.textContent=changed?'一筆を反映しました。取り消しで戻せます。':'この範囲で変わる画素がありません。';
          }).catch(error=>{
            if(current()&&!controller.signal.aborted)status.textContent=error instanceof Error?error.message:String(error);
          }).finally(()=>{if(pending===controller){pending=null;panel.ariaBusy="false";api.onContext?.();}});
      },
    });
  }
  const trial=wetTrial(settings,api.trialInput);
  for(const field of fields)field.addEventListener('input',trial.update);
  const sourceButton=button('修復元を指定',()=>api.activate(()=>arm(true)),status);
  const start=button('キャンバスで使う',()=>api.activate(()=>arm()),status);
  const stop=button('筆を終了',()=>{leave();api.left();},status);
  const actions=document.createElement('div');actions.className='box-actions';actions.append(sourceButton,start,toolConfirmation(stop,'cancel'));
  for(const field of [mode,reference,sourceLayer,...fields,separate,aligned,selectedPatch])field.onchange=()=>{
    if(field===mode)trial.baseline();else trial.update();
    if(field===reference)suspendedLayer=false;
    if(field===mode&&needsSource(selected())){flat.value=fibres.value="0";}
    if(field===mode||field===reference||field===sourceLayer){offset=null;anchor=null;}
    try{localStorage.setItem(key,snapshot());}catch{/* the current tool still works */}
    if(fields.includes(field as HTMLInputElement))remember();
    if((field===size||field===strength)&&field.validity.valid)api.onBrushControls?.();
    describe();
    if(cancelDrawing&&!pending)arm();
  };
  panel.append(summary,options,target,advanced,actions,status);
  host.append(panel);
  const more=toolDetails(panel,'混色・採取設定',trial.root,reference.parentElement!,sourceLayer.parentElement!,separate.parentElement!,aligned.parentElement!,pigment.parentElement!,water.parentElement!,advanced);
  advanced.open=true;
  more.bar.prepend(sourceButton,stop);actions.remove();
  stop.textContent='採取中止';
  describe();
  let recipe='';
  const saved=new Map<string,string[]>();
  const recipesKey=key+'.overrides';
  try{
    const overrides=JSON.parse(localStorage.getItem(recipesKey)??'{}');
    for(const preset of wetPresets){
      const values=overrides[preset.id];
      if(Array.isArray(values)&&values.length===fields.length&&fields.every((field,i)=>
        typeof values[i]==='string'&&values[i]!==''&&Number.isInteger(+values[i])&&
        +values[i]>=+field.min&&+values[i]<=+field.max))saved.set(preset.id,values);
    }
  }catch{/* In-memory settings remain available. */}
  const remember=()=>{
    if(!recipe)return;
    saved.set(recipe,fields.map(f=>f.value));
    try{localStorage.setItem(recipesKey,JSON.stringify(Object.fromEntries(saved)));}catch{/* Storage optional. */}
  };
  function openPreset(id:string){
    const p=wetPresets.find(brush=>brush.id===id)?.settings;
    if(!p)return;
    remember();recipe=id;
    leave();anchor=null;offset=null;mode.value=p.mode;
    mode.parentElement!.hidden=true;
    const values=[p.size,p.strength,p.pigment,p.diffusion,p.edge,p.grain,p.paperScale,p.absorb,p.thickness,p.water,
      p.waterInput,p.pigmentInput,p.waterSpeed,p.pigmentSpeed,p.pickup,p.retention,p.load,p.flat,p.fibres];
    fields.forEach((field,i)=>{field.value=String(Math.round((values[i]??0)*(field===size||field===paperScale?1:100)));});
    saved.get(id)?.forEach((v,i)=>fields[i]!.value=v);
    trial.baseline();panel.open=true;describe();
    try{localStorage.setItem(key,snapshot());}catch{/* allow drawing without storage */}
    arm();
  }
  return {openPreset,recipe:()=>recipe,controls:()=>({size:size.valueAsNumber,strength:strength.valueAsNumber}),adjust:(index:0|1,value:number)=>{
    const input=fields[index]!;
    const next=Math.max(+input.min,Math.min(+input.max,Math.round(value)));
    if(!Number.isFinite(next)||input.valueAsNumber===next)return;
    input.value=String(next);
    // The gesture reads these values at pen-down. Re-arming on every tick
    // would cancel a stroke and rebuild the whole reference panel.
    trial.update();remember();
    try{localStorage.setItem(key,snapshot());}catch{/* storage optional */}
  },open:()=>{panel.open=true;arm();},openRepair:(kind:'clone'|'heal'|'patch')=>{
      remember();recipe='';mode.parentElement!.hidden=false;
      for(const option of mode.options)option.hidden=!needsSource(option.value as WetMode);
      leave();if(selected()!==kind)anchor=null;mode.value=kind;flat.value=fibres.value='0';offset=null;panel.open=true;
      try{localStorage.setItem(key,snapshot());}catch{/* settings remain usable */}
      describe();arm();
    },stop:()=>{remember();recipe='';leave();},settings,refresh:describe,
    focusReference:()=>{panel.open=true;more.show(true);reference.focus();},
    context:()=>({tool:wetModes.find(([name])=>name===selected())?.[1]??'混色・修復',
      reference:reference.value==='merged'?'全レイヤー':anchor&&needsSource(selected())?anchor.layerName:'描画先のレイヤー',
      separate:separate.checked||reference.value==='merged',pending:!!pending||!!api.current()?.drawing.paintPending}),
    exportNative():PortableSectionInput{
      return {id:sectionId,type:sectionType,required:false,bytes:new TextEncoder().encode(snapshot())};
    },
    restoreNative(sections:readonly PortableSectionInput[]){
      const section=sections.find(part=>part.id===sectionId&&part.type===sectionType);
      if(!section||section.bytes.byteLength>2048)return;
      try{restorePreferences(new TextDecoder().decode(section.bytes));offset=null;describe();}
      catch{/* a damaged optional section leaves the saved pixels and usable settings */}
    }
  };
}
