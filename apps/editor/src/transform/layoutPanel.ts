import './layerChoices.css';
import {toolConfirmation} from '../ui/toolConfirmation';
import type {LayerId} from '@illustro/core';
import {button,selectField} from '../artwork/tools';
import {alignLayers,type Arrangement,type LayoutItem,type LayoutMove} from './layout';
import {groupTransformPlan,type GroupTransformOptions} from './groupTransform';
import {recommendInterpolation,type ArtworkKind} from './interpolationAdvice';

export type LayoutSource=Readonly<{
  items:readonly LayoutItem[];reference:LayoutItem;width:number;height:number;valid:()=>boolean;
  apply:(moves:readonly LayoutMove[])=>Promise<void>;
  applyGroup?:(options:GroupTransformOptions)=>Promise<void>;
}>;
export function installLayoutPanel(host:HTMLElement,capture:(groupOnly?:boolean)=>Promise<LayoutSource>){
  const panel=document.createElement('details');panel.className='c06-clipboard-panel';
  const heading=document.createElement('summary');heading.textContent='レイヤーの整列・均等配置';
  const controls=document.createElement('div');controls.className='c06-clipboard-grid';
  const mode=selectField(controls,'並べ方',[
    ['left','左端をそろえる'],['center-x','横の中心をそろえる'],['right','右端をそろえる'],
    ['top','上端をそろえる'],['center-y','縦の中心をそろえる'],['bottom','下端をそろえる'],
    ['spread-x','横に等間隔'],['spread-y','縦に等間隔']
  ] as const);
  const reference=selectField(controls,'動かさない基準',[]);
  const choices=document.createElement('div');choices.className='layout-choices';choices.role='group';choices.ariaLabel='並べ方';
  mode.dataset.workspaceNative='';mode.closest('label')!.hidden=true;
  for(const [index,option] of [...mode.options].entries()){
    const choice=document.createElement('button');choice.type='button';choice.title=choice.ariaLabel=option.label;
    choice.dataset.arrangement=option.value;
    const vertical=(index>=3&&index<6)||index===7,spread=index>=6;
    const axis=4+12*(index%3);
    const marks=spread?
      '<path d="M3 5h5v22H3zM13 9h6v14h-6zM24 5h5v22h-5z" fill="currentColor"/>':
      '<path d="M'+axis+' 2v28" stroke="currentColor" stroke-dasharray="2 1"/>'+
      [17,10].map((width,i)=>'<rect x="'+(axis-width*(index%3)/2)+'" y="'+(6+i*12)+'" width="'+width+'" height="8" rx="1" fill="currentColor"/>').join('');
    choice.innerHTML='<svg viewBox="0 0 32 32" aria-hidden="true"><g transform="'+(vertical?'matrix(0 1 1 0 0 0)':'translate(0 0)')+'">'+marks+'</g></svg>';
    choice.append(['左','左右中央','右','上','上下中央','下','横に等間隔','縦に等間隔'][index]!);
    choice.onclick=()=>{mode.value=option.value;mode.dispatchEvent(new Event('change',{bubbles:true}));};
    choices.append(choice);
  }
  controls.prepend(choices);
  const syncChoices=()=>{
    for(const choice of choices.querySelectorAll('button')){
      const value=choice.dataset.arrangement!;
      choice.hidden=value.startsWith('spread')&&(source?.items.length??0)<3;
      choice.ariaPressed=String(value===mode.value);
    }
    reference.closest('label')!.hidden=mode.value.startsWith('spread');
  };
  const status=document.createElement('output');status.setAttribute('role','status');
  const preview=document.createElement('canvas');preview.hidden=true;preview.style.maxWidth='100%';
  const groupFields=document.createElement('fieldset'),groupLegend=document.createElement('legend');
  groupLegend.textContent='選択したレイヤーをまとめて変形';groupFields.append(groupLegend);
  const groupControls=document.createElement('div');groupControls.className='c06-clipboard-grid';
  const numeric=(label:string,initial:number,min:number,max:number,step:number)=>{
    const field=document.createElement('label'),input=document.createElement('input');
    input.type='number';input.value=String(initial);input.min=String(min);input.max=String(max);input.step=String(step);
    field.append(label,input);groupControls.append(field);return input;
  };
  const dx=numeric('横へ移動（px）',0,-8192,8192,1),dy=numeric('縦へ移動（px）',0,-8192,8192,1);
  const sx=numeric('横の倍率',1,-16,16,.01),sy=numeric('縦の倍率',1,-16,16,.01);
  const angle=numeric('回転角度（°）',0,-360,360,.5);
  const interp=document.createElement('select');
  for(const [key,label] of [['bilinear','なめらか'],['nearest','ドット絵'],['area','縮小向け']] as const)
    interp.add(new Option(label,key));
  const interpolation=document.createElement('label');interpolation.append('画像の補間方法',interp);
  groupControls.append(interpolation);
  const genre=document.createElement('select');
  for(const [value,title] of [
    ['illustration','一般的なイラスト'],['line-art','線画'],['pixel-art','ドット絵'],['photo','写真']
  ] as const)genre.add(new Option(title,value));
  const genreLabel=document.createElement('label');genreLabel.append('絵の種類（おすすめ用）',genre);
  const groupAdvice=document.createElement('output');groupAdvice.setAttribute('aria-live','polite');
  const groupAdviceApply=button('おすすめを選ぶ',()=>{
    interp.value=groupRecommended().value;
    groupPreview.hidden=true;
  },status);
  groupControls.append(genreLabel,groupAdvice,groupAdviceApply);
  function groupRecommended(){
    return recommendInterpolation(genre.value as ArtworkKind,{
      mode:'affine',sx:sx.valueAsNumber,sy:sy.valueAsNumber,
      angle:angle.valueAsNumber,shear:0
    });
  }
  const showAdvice=()=>{
    const recommended=groupRecommended();
    groupAdvice.textContent='おすすめ：'+recommended.label+'。'+recommended.reason+
      ' 現在の設定は自動では変更しません。';
  };
  groupControls.addEventListener('input',()=>{groupPreview.hidden=true;showAdvice();});
  groupControls.addEventListener('change',()=>{groupPreview.hidden=true;showAdvice();});
  showAdvice();
  const groupPreview=document.createElement('canvas');groupPreview.hidden=true;
  groupPreview.style.maxWidth='100%';
  const groupHelp=document.createElement('p');
  groupHelp.textContent='1回の操作でまとめて移動・拡縮・回転します。破線は変更前、実線は変更後の位置です。移動・回転・拡縮は元画像から繰り返し編集できます。図形と文字は元の編集情報から描き直します。画像リンク・線画領域・グラデーション・ゆがみ・変形後に描いた線があるレイヤーは個別に編集してください。';
  groupFields.append(groupControls,groupHelp);
  preview.setAttribute('aria-label','青は移動先、破線は現位置');
  let source:LayoutSource|null=null,moves:readonly LayoutMove[]=[];
  // Closing, cancelling or switching work also retires in-flight captures.
  // The source closes over the selected layers' full resolution snapshots.
  let generation=0;
  function invalidate(){
    generation++;
    source=null;moves=[];preview.hidden=true;groupPreview.hidden=true;apply.disabled=true;
    footer.hidden=true;start.hidden=false;
    syncChoices();
  }
  async function readSource(groupOnly:boolean){
    const request=++generation;
    try{
      const result=await capture(groupOnly);
      if(request!==generation||!panel.open||!result.valid())return;
      source=result;
      return result;
    }catch(error){
      if(request===generation&&panel.open)throw error;
    }
  }
  function render(){
    syncChoices();
    if(!source?.valid()){invalidate();return;}
    const active=source.items.find(item=>item.id===reference.value as LayerId)??source.reference;
    moves=alignLayers(source.items,active,mode.value as Arrangement);
    const ratio=Math.min(1,380/Math.max(source.width,source.height));
    preview.width=Math.max(1,Math.round(source.width*ratio));preview.height=Math.max(1,Math.round(source.height*ratio));
    const ctx=preview.getContext('2d');
    if(ctx){
      ctx.scale(ratio,ratio);ctx.fillStyle='#252a32';ctx.fillRect(0,0,source.width,source.height);
      ctx.lineWidth=1.5/ratio;
      for(const {item,dx,dy} of moves){
        const {x,y,width,height}=item.bounds;
        ctx.setLineDash([4/ratio,3/ratio]);ctx.strokeStyle='#a0a8b6';ctx.strokeRect(x,y,width,height);
        ctx.setLineDash([]);ctx.strokeStyle=item.id===active.id?'#ffb64e':'#66c8ee';ctx.strokeRect(x+dx,y+dy,width,height);
      }
    }
    preview.hidden=false;apply.disabled=!moves.some(move=>Math.abs(move.dx)+Math.abs(move.dy)>.01);
    status.textContent=(mode.value.startsWith('spread')?'両端を固定。':'基準は「'+active.name+'」。')+'破線は現在の位置、実線は移動先です。';
  }
  const groupOptions=():GroupTransformOptions=>({
    dx:dx.valueAsNumber,dy:dy.valueAsNumber,
    sx:sx.valueAsNumber,sy:sy.valueAsNumber,angle:angle.valueAsNumber,
    interpolation:interp.value as GroupTransformOptions['interpolation']
  });
  const groupShow=button('まとめて変形する位置を確認',()=>{
    if(!source?.valid()||!source.applyGroup)throw Error('複数レイヤーを確認してください。');
    const planned=groupTransformPlan(source.items,source.width,source.height,groupOptions());
    const ratio=Math.min(1,380/Math.max(source.width,source.height));
    groupPreview.width=Math.max(1,Math.round(source.width*ratio));
    groupPreview.height=Math.max(1,Math.round(source.height*ratio));
    const ctx=groupPreview.getContext('2d');
    if(ctx){
      ctx.setTransform(ratio,0,0,ratio,0,0);
      ctx.fillStyle='#222934';ctx.fillRect(0,0,source.width,source.height);
      ctx.lineWidth=1.5/ratio;
      planned.outlines.forEach((line,index)=>{
        ctx.strokeStyle='#aaaeb8';ctx.setLineDash([4/ratio,3/ratio]);
        const {x,y,width,height}=line.before;ctx.strokeRect(x,y,width,height);
        ctx.setLineDash([]);ctx.strokeStyle=index%2?'#ffbd66':'#63d3f4';
        ctx.beginPath();line.after.forEach((pt,i)=>{
          if(!i)ctx.moveTo(pt.x,pt.y);else ctx.lineTo(pt.x,pt.y);
        });ctx.closePath();ctx.stroke();
      });
    }
    groupPreview.hidden=false;
    status.textContent='破線が現在の範囲、実線が変形後の範囲です。複数レイヤーを統合せず、一回の操作で確定します。';
  },status);
  const groupApply=button('選択したレイヤーをまとめて変形する',async()=>{
    if(!source?.valid()||!source.applyGroup)throw Error('複数レイヤーを確認してください。');
    const options=groupOptions();
    if(!options.dx&&!options.dy&&options.sx===1&&options.sy===1&&options.angle%360===0)
      throw Error('移動量・倍率・角度のいずれかを変更してください。');
    groupTransformPlan(source.items,source.width,source.height,options);
    const current=source;
    await current.applyGroup!(options);
    if(current!==source)return;
    invalidate();
    status.textContent='複数レイヤーの変形を反映しました。1回のUndoでまとめて元へ戻せます。';
  },status);
  groupFields.append(groupShow,groupApply,groupPreview);
  async function readAlignment(){
    invalidate();status.textContent='対象を確認中…';
    const current=await readSource(false);if(!current)return;
    if(current.items.length<3&&mode.value.startsWith('spread'))mode.value='left';
    const refs=current.items.some(item=>item.id===current.reference.id)?current.items:[current.reference,...current.items];
    reference.replaceChildren(...refs.map(item=>new Option(item.name,item.id)));
    reference.value=current.reference.id;groupPreview.hidden=true;footer.hidden=false;
    start.hidden=host.dataset.activeToolPanel==='batchLayout';
    controls.dispatchEvent(new Event('change'));
  }
  const start=button('複数選択したレイヤーを確認',readAlignment,status);
  const apply=button('この位置に適用',async()=>{
    if(!source?.valid()||!moves.length)throw Error('作品が変わりました。レイヤーを選び直してください。');
    const current=source;
    await current.apply(moves);
    if(current!==source)return;
    invalidate();status.textContent='整列を反映しました。一回のUndoで元の位置に戻せます。';
  },status);
  const cancel=button('候補を取り消す',()=>{invalidate();status.textContent='整列を取り消しました。';},status);
  controls.onchange=()=>{try{render();}catch(error){moves=[];preview.hidden=true;apply.disabled=true;status.textContent=error instanceof Error?error.message:String(error);}};
  apply.disabled=true;
  panel.ontoggle=()=>{if(!panel.open)invalidate();};
  syncChoices();
  panel.dataset.toolPanel='batchLayout';
  const alignment=document.createElement('div');alignment.className='alignment-editor';
  const footer=document.createElement('div');footer.className='layout-confirm';footer.hidden=true;
  footer.append(toolConfirmation(cancel,'cancel'),toolConfirmation(apply,'apply'));
  alignment.append(controls,preview,footer,start);
  panel.append(heading,alignment,groupFields,status);host.append(panel);
  function show(group:boolean){
    panel.open=true;invalidate();
    alignment.hidden=group;groupFields.hidden=!group;
    heading.textContent=group?'まとめて移動・変形':'レイヤーの整列・均等配置';
    panel.scrollIntoView({block:'start'});
  }
  return {invalidate,openAlign:(spread:boolean)=>{
    show(false);mode.value=spread?'spread-x':'left';
    void readAlignment().catch(error=>{status.textContent=error instanceof Error?error.message:String(error);});
  },openGroup:()=>{
    show(true);
    dx.value=dy.value=angle.value='0';sx.value=sy.value='1';
    status.textContent='対象を確認中…';
    void readSource(true).then(result=>{
      if(!result||result!==source)return;
      groupLegend.textContent=result.items.length+'枚を移動・変形';
      status.textContent=result.items.map(item=>item.name).join('、');
      reference.replaceChildren(...result.items.map(item=>new Option(item.name,item.id)));
      groupFields.scrollIntoView({block:'nearest'});
    }).catch(error=>{status.textContent=error instanceof Error?error.message:String(error);});
  }};
}
