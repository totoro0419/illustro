// Drawing memories store engine values (px or %), never slider coordinates.
// A saved size may exceed this brush's preferred track but still be valid
// through the keypad. Only values on the track get ticks and magnetic stops.
type Marks={values:number[];toggle:(value:number)=>boolean};
const marks=new WeakMap<HTMLInputElement,Marks>();

export function drawingTicks(range:HTMLInputElement,number:HTMLInputElement){
  const strip=document.createElement('span');
  strip.className='drawing-ticks';strip.ariaHidden='true';
  range.after(strip);
  const id=()=>range.id==='size'?range.dataset.sizeSource:document.querySelector<HTMLInputElement>('#size')?.dataset.sizeSource;
  const key=()=>'illustro.drawing-marks.v1.'+range.id+'.'+(id()??'');
  let ticks:{fraction:number;value:number}[]=[];
  const memory:Marks={values:[],toggle(value){
    const next=memory.values.includes(value)?memory.values.filter(n=>n!==value):[...memory.values,value];
    if(next.length>3)return false;
    try{
      if(next.length)localStorage.setItem(key(),JSON.stringify(next));
      else localStorage.removeItem(key());
    }catch{return false;}
    memory.values=next;paint();return true;
  }};
  marks.set(number,memory);
  const paint=()=>{
    const isSize=range.id==='size';
    const lo=Number(isSize?range.dataset.sizeLow:range.min),hi=Number(isSize?range.dataset.sizeHigh:range.max);
    const position=(v:number)=>isSize&&lo>0?Math.log(v/lo)/Math.log(hi/lo):(v-lo)/(hi-lo);
    ticks=memory.values.filter(v=>hi>lo&&v>=lo&&v<=hi).map(value=>({fraction:position(value),value}));
    strip.replaceChildren(...ticks.map(t=>{
      const tick=document.createElement('i');tick.style.left=t.fraction*100+'%';return tick;
    }));
  };
  let active='';
  const refresh=()=>{
    if(active!==key()){
      active=key();memory.values=[];
      try{
        const data:unknown=JSON.parse(localStorage.getItem(active)??'[]');
        if(Array.isArray(data))memory.values=data.filter(Number.isFinite).slice(0,3);
      }catch{/* Missing storage must never disable drawing. */}
    }
    paint();
  };
  range.addEventListener('studio-reset-values',refresh);
  const observer=new MutationObserver(refresh);
  observer.observe(range,{attributes:true,attributeFilter:['min','max','data-size-low','data-size-high','data-size-source']});
  if(range.id!=='size')observer.observe(document.getElementById('size')!,{attributes:true,attributeFilter:['data-size-source']});
  refresh();
  return ()=>ticks;
}

export function drawingMarkKeys(pad:HTMLElement,choose:(value:string)=>void){
  const row=document.createElement('div');row.className='drawing-mark-keys';row.hidden=true;
  const star=document.createElement('button');star.type='button';row.append(star);
  const slots=Array.from({length:3},()=>{
    const b=document.createElement('button');b.type='button';
    b.onclick=()=>choose(b.value);
    row.append(b);return b;
  });
  const hint=document.createElement('small');hint.textContent='よく使う値を保存';row.append(hint);
  pad.querySelector('.studio-number-grid')!.before(row);
  return function show(field:HTMLInputElement,draft:string,unit:string,valid:boolean){
    const memory=marks.get(field);
    row.hidden=!memory;if(!memory)return;
    const value=Number(draft),stored=valid&&memory.values.includes(value);
    star.textContent=stored?'★':'☆';star.ariaPressed=String(stored);
    star.disabled=!valid||(!stored&&memory.values.length>=slots.length);
    star.title=star.ariaLabel=stored?'この値を目盛りから外す':'この値を目盛りに保存';
    for(const [i,button] of slots.entries()){
      const n=memory.values[i];
      button.hidden=n===undefined;
      if(n===undefined)continue;
      button.disabled=n<+field.min||n>+field.max;
      button.value=String(n);button.textContent=n+unit;
      button.title=button.ariaLabel=n+unit+'を使う';
    }
    hint.hidden=!!memory.values.length;
    star.onclick=()=>{
      if(memory.toggle(value))show(field,draft,unit,valid);
      else pad.querySelector<HTMLOutputElement>('.studio-number-error')!.value='目盛りを保存できませんでした';
    };
  };
}
