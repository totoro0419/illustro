import {normalizeSymmetry,symmetryCopies,type SymmetrySettings} from '../strokeSymmetry';
import {button,labelledField,locate,numberField,selectField,type ArtworkActions} from './tools';
import {visualChoices} from './visualChoices';

export function installSymmetryPanel(host:HTMLElement,api:ArtworkActions,apply:(settings:SymmetrySettings)=>void){
  const panel=document.createElement('details');panel.className='art-symmetry';
  const heading=document.createElement('summary');
  const rows=document.createElement('div');rows.className='c06-clipboard-grid';
  const status=document.createElement('output');status.setAttribute('role','status');
  const kind=selectField(rows,'反映方法',[['off','使わない'],['mirror','鏡写し'],['radial','放射'],['kaleidoscope','万華鏡']] as const);
  const choices=visualChoices(kind,'対称描画',(mode,item)=>{
    const copies=symmetryCopies(normalizeSymmetry({mode:mode as SymmetrySettings['mode'],angle:90,count:4}));
    const stroke='<path d="M4 -2Q10 -12 18 -3Q10 -5 4 -2Z" fill="currentColor"/>';
    const axis=mode==='mirror'||mode==='kaleidoscope'?'<path d="M0 -19V19" stroke="currentColor" stroke-dasharray="3 2"/>':'';
    const reflected=copies.map(c=>'<g opacity=".66" transform="rotate('+c.angle*180/Math.PI+') scale(1 '+(c.mirror?-1:1)+')">'+stroke+'</g>').join('');
    item.innerHTML='<svg aria-hidden="true" viewBox="-22 -21 44 42">'+axis+stroke+reflected+'</svg>';
  },{off:'オフ'});
  const count=numberField(rows,'分割数',4,2,12);
  const erase=document.createElement('input');erase.type='checkbox';labelledField(rows,'消しゴムにも使う',erase);
  const precise=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent='軸を数値で調整';precise.append(summary);rows.append(precise);
  const x=numberField(precise,'中心 X（px）',0,-16384,16384,.5),y=numberField(precise,'中心 Y（px）',0,-16384,16384,.5);
  const angle=numberField(precise,'基準の角度（°）',0,-360,360,.5);
  let positioned=false;
  function sync(){
    choices.sync();
    heading.textContent=kind.value==='off'?'対称描画':'対称描画 · '+kind.selectedOptions[0]!.label;
    count.disabled=count.parentElement!.hidden=kind.value==='mirror'||kind.value==='off';
    erase.parentElement!.hidden=precise.hidden=kind.value==='off';
    if(kind.value==='off')status.textContent='';
  }
  const confirm=()=>{
    if(!positioned&&kind.value!=='off'){
      const current=api.context();
      if(!current)return;
      x.value=String(current.width/2);y.value=String(current.height/2);
      angle.value='90';positioned=true;
    }
    sync();
    apply(normalizeSymmetry({mode:kind.value as SymmetrySettings['mode'],x:x.valueAsNumber,y:y.valueAsNumber,
      angle:angle.valueAsNumber,count:count.valueAsNumber,erase:erase.checked}));
  };
  rows.addEventListener('change',confirm);
  const axis=button('キャンバスで軸を置く',()=>{
    const current=api.context();
    if(!current)throw Error('作品を開いてください。');
    status.textContent='中心をタップするか、軸の向きへドラッグします。';
    locate(current.drawing,points=>{
      if(current.drawing!==api.context()?.drawing)return;
      const start=points[0]!,end=points.at(-1)!;
      x.value=String(Math.round(start.x));y.value=String(Math.round(start.y));
      if(Math.hypot(end.x-start.x,end.y-start.y)>1)
        angle.value=String(Math.round(Math.atan2(end.y-start.y,end.x-start.x)*180/Math.PI));
      else if(!positioned)angle.value='90';
      positioned=true;
      if(kind.value==='off')kind.value='mirror';
      confirm();status.textContent='次の一筆から反映します。Shiftを押して描き始めると、その一筆だけ解除できます。';
    });
    document.dispatchEvent(new Event('illustro:ruler-canvas'));
  },status);
  axis.className='art-axis';choices.row.after(axis);
  panel.append(heading,rows,status);
  (host.querySelector('[data-tool-panel=rulers]')??host).append(panel);
  return {restore(settings:SymmetrySettings){
    positioned=settings.mode!=='off'||!!(settings.x||settings.y||settings.angle);
    kind.value=settings.mode;x.value=String(settings.x);y.value=String(settings.y);angle.value=String(settings.angle);
    count.value=String(settings.count);erase.checked=settings.erase;status.textContent='';sync();
  }};
}
