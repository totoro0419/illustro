import {motion,playMotion} from './motion';
import type {FoundationPreset} from '@illustro/brush-rt';
import './brushVisuals.css';

type Edit = (update:(preset:FoundationPreset)=>void)=>boolean;
type Fade = NonNullable<FoundationPreset['forceFade']>;

const fades=[
  ['自然',.15,.22,.025,.5],['鋭い',.15,.22,.025,.19],['丸い',.15,.22,.22,.84],
  ['長い',.46,.46,.025,.44],['筆風',.28,.22,.025,.7]
] as const;

function tile(label:string){
  const button=document.createElement('button');button.type='button';
  button.title=button.ariaLabel=label;
  return button;
}

// A normalized tip silhouette lets all five lengths be compared at one scale.
// The full live sample above still uses the selected brush's renderer.
export function taperChoices(edit:Edit){
  const bar=document.createElement('div');bar.className='taper-options';
  bar.role='group';bar.ariaLabel='入り抜きの形';
  const entries=fades.map(([name,start,end,minimum,mid])=>{
    const fade:Fade={enabled:true,scope:'brush',start,end,minimum,curve:[[0,0],[.5,mid],[1,1]]};
    const button=tile(name);
    const points=Array.from({length:57},(_,i)=>{
      const t=i/56,k=Math.min(1,Math.sqrt(t/start),Math.pow((1-t)/end,.4));
      const value=k<.5?2*k*mid:mid+2*(k-.5)*(1-mid);
      return [2+i,6*(minimum+(1-minimum)*value)] as const;
    });
    const outline=[...points.map(([x,y])=>x+','+(8-y)),...points.reverse().map(([x,y])=>x+','+(8+y))];
    button.innerHTML='<svg aria-hidden="true" viewBox="0 0 60 16"><polygon fill="currentColor" points="'+outline.join(' ')+'"/></svg>';
    button.append(name);
    button.onclick=()=>{
      if(edit(p=>{p.forceFade=structuredClone(fade);})){
        playMotion(button.querySelector('svg')!,'taper-sample',[
          {clipPath:'inset(0 96% 0 0)'},{clipPath:'inset(0 0% 0 0)'}
        ],{duration:motion.travel,easing:motion.settle});
      }
    };
    bar.append(button);
    return {button,fade};
  });
  return {bar,reflect(value:Fade|undefined){
    for(const {button,fade} of entries)button.ariaPressed=String(!!value?.enabled&&
      fade.start===value.start&&fade.end===value.end&&fade.minimum===value.minimum&&
      JSON.stringify(fade.curve)===JSON.stringify(value.curve));
  }};
}

const shapes:Record<string,string>={
  round:'M -36 0 a36 36 0 1 0 72 0 a36 36 0 1 0 -72 0',
  ellipse:'M -36 0 a36 26 0 1 0 72 0 a36 26 0 1 0 -72 0',
  rect:'M-36 -36H36V36H-36Z',
  bristle:'M-36 -25H36V-17H-36Z M-35 -12H33V-6H-35Z M-36 -2H36V7H-36Z M-30 12H36V16H-30Z M-35 20H32V25H-35Z',
  star:'M0 -36L10 -11L35 -10L15 6L22 31L0 17L-22 31L-15 6L-35 -10L-10 -11Z',
  leaf:'M-36 26Q-28 -32 36 -26Q30 34 -36 26Z'
};
export function tipEditor(select:HTMLSelectElement,edit:Edit){
  const editor=document.createElement('div');editor.className='tip-editor';
  const choices=document.createElement('div');choices.className='tip-shapes';choices.role='group';choices.ariaLabel='先端の形';
  select.dataset.workspaceNative='';select.closest('label')!.hidden=true;
  for(const option of select.options){
    const path=shapes[option.value];if(!path)continue;
    const shape=tile(option.label);shape.dataset.shape=option.value;
    shape.innerHTML='<svg aria-hidden="true" viewBox="-42 -42 84 84"><path fill="currentColor" d="'+path+'"/></svg>';
    shape.onclick=()=>{
      if(select.value===option.value)return;
      select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));
      // Keep the draggable angle and aspect handles at their actual values.
      playMotion(shape.querySelector('svg')!,'tip-choice',[
        {scale:'.72',rotate:'-12deg'},{scale:'1',rotate:'0deg'}
      ],{duration:motion.enter,easing:motion.spring});
    };
    choices.append(shape);
  }
  const figure=document.createElement('canvas');figure.width=288;figure.height=256;
  figure.ariaLabel='丸を動かして回転、四角を動かして縦横比を調整';
  const help=document.createElement('small');help.textContent='● 回転　■ 縦横比';
  editor.append(choices,figure,help);
  let current:FoundationPreset|undefined;
  let drag:{id:number;mode:'angle'|'aspect';angle:number;aspect:number;key:string}|null=null;
  let mask:HTMLCanvasElement|undefined,maskKey='';
  const draw=()=>{
    if(!current||!figure.clientWidth)return;
    const {angle,aspect,shape,resource}=current.tip;
    const ctx=figure.getContext('2d')!;
    ctx.setTransform(2,0,0,2,144,128);ctx.clearRect(-72,-64,144,128);
    const style=getComputedStyle(figure);
    ctx.rotate(angle);
    ctx.save();ctx.scale(1,aspect);
    ctx.fillStyle=style.color;ctx.globalAlpha=.62;
    if(shape==='mask'&&resource&&current.resources[resource]){
      const img=current.resources[resource]!;
      const key=JSON.stringify([img.width,img.height,img.alpha]);
      if(maskKey!==key||!mask){
        maskKey=key;mask=document.createElement('canvas');mask.width=img.width;mask.height=img.height;
        const source=mask.getContext('2d')!,data=source.createImageData(img.width,img.height);
        for(let i=0;i<img.alpha.length;i++)data.data[i*4+3]=Math.round(img.alpha[i]!*255);
        source.putImageData(data,0,0);source.globalCompositeOperation='source-in';source.fillStyle=style.color;source.fillRect(0,0,img.width,img.height);
      }
      ctx.drawImage(mask,-36,-36,72,72);
    }else ctx.fill(new Path2D(shapes[shape]??shapes.round!));
    ctx.restore();
    ctx.fillStyle=ctx.strokeStyle=style.getPropertyValue('--a-focus');
    ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(-37,0);ctx.lineTo(50,0);ctx.stroke();
    ctx.beginPath();ctx.arc(50,0,6,0,Math.PI*2);ctx.fill();
    ctx.fillRect(-6,-36*aspect-6,12,12);
    ctx.strokeStyle=style.getPropertyValue('--a-surface');
    ctx.strokeRect(-6,-36*aspect-6,12,12);ctx.stroke();
  };
  const point=(e:PointerEvent)=>{
    const r=figure.getBoundingClientRect();
    return {x:(e.clientX-r.left)*144/r.width-72,y:(e.clientY-r.top)*128/r.height-64};
  };
  figure.onpointerdown=e=>{
    if(!current||drag||e.button||!e.isPrimary)return;
    const {x,y}=point(e),{angle,aspect}=current.tip;
    const dist=Math.hypot(x-36*aspect*Math.sin(angle),y+36*aspect*Math.cos(angle));
    const mode=dist<22?'aspect':'angle';
    if(mode==='angle'&&Math.hypot(x,y)<16)return;
    drag={id:e.pointerId,mode,angle,aspect,key:current.id};
    figure.setPointerCapture(e.pointerId);e.preventDefault();
  };
  function update(e:PointerEvent){
    if(!drag||drag.id!==e.pointerId||current?.id!==drag.key)return;
    const {x,y}=point(e),{mode,angle}=drag;
    if(mode==='angle'&&Math.hypot(x,y)<8)return;
    const value=mode==='angle'?Math.atan2(y,x):Math.max(.01,Math.min(1,(x*Math.sin(angle)-y*Math.cos(angle))/36));
    if(Math.abs(current.tip[mode]-value)>.0001)edit(p=>{p.tip[mode]=value;});
  }
  figure.onpointermove=update;
  figure.onpointerup=e=>{if(drag?.id===e.pointerId){update(e);drag=null;}};
  figure.onpointercancel=figure.onlostpointercapture=e=>{
    if(drag?.id!==e.pointerId)return;
    const before=drag;drag=null;
    if(before.key===current?.id)edit(p=>{p.tip[before.mode]=before[before.mode];});
  };
  new ResizeObserver(draw).observe(figure);
  return {editor,reflect(p:FoundationPreset){
    current=p;
    choices.hidden=p.renderer==='sweep';
    for(const b of choices.querySelectorAll('button'))b.ariaPressed=String(b.dataset.shape===p.tip.shape);
    draw();
  }};
}
