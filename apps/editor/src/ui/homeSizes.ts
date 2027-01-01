import {icon} from './icons';

export function drawShape(node:HTMLElement,w:number,h:number,max:number){
  const scale=max/Math.max(w,h);
  node.style.width=Math.max(1,w*scale)+'px';
  node.style.height=Math.max(1,h*scale)+'px';
}

// Touch scroll and page buttons share one strip. CSS sizes whole columns, so
// a partial card isn't the only cue that there are more formats off screen.
export function sizeRows(host:HTMLElement,refresh:()=>void){
  const sync=(line:Element)=>{
    const navigation=line.previousElementSibling!.querySelector('nav')!;
    const overflow=line.scrollWidth-line.clientWidth;
    navigation.hidden=overflow<=1;
    const [prev,next]=navigation.querySelectorAll('button');
    prev!.disabled=line.scrollLeft<1;
    next!.disabled=line.scrollLeft>=overflow-1;
  };
  const resize=new ResizeObserver(entries=>{
    for(const entry of entries)if(entry.target.isConnected)sync(entry.target);
  });
  const clear=()=>{resize.disconnect();host.replaceChildren();};
  const group=(label:string)=>{
    const line=document.createElement('div');line.className='ih-size-presets';
    line.onscroll=()=>sync(line);
    const heading=document.createElement('div'),title=document.createElement('small'),nav=document.createElement('nav');
    heading.className='ih-size-heading';title.textContent=label;
    nav.hidden=true;nav.ariaLabel=label;
    for(const direction of [-1,1]){
      const b=document.createElement('button');b.type='button';b.innerHTML=icon('back');
      b.ariaLabel=direction<0?'前のサイズ':'次のサイズ';
      b.onclick=()=>line.scrollBy({left:direction*(line.clientWidth-4)});
      nav.append(b);
    }
    heading.append(title,nav);host.append(heading,line);resize.observe(line);
    return (name:string,w:number,h:number,apply:()=>void,dpi?:number)=>{
      const b=document.createElement('button');b.type='button';b.dataset.ihPreset=w+'x'+h;
      if(dpi)b.dataset.dpi=String(dpi);
      const frame=document.createElement('span'),shape=document.createElement('i'),size=document.createElement('small');
      drawShape(shape,w,h,32);frame.append(shape);size.textContent=w+' × '+h;
      b.title=name;b.append(frame,name,size);b.onclick=()=>{apply();refresh();};line.append(b);
      return b;
    };
  };
  const mark=(dimensions:{width:number;height:number;dpi:number}|null)=>{
    const target=dimensions&&dimensions.width+'x'+dimensions.height;
    for(const preset of host.querySelectorAll<HTMLButtonElement>('[data-ih-preset]')){
      const match=preset.dataset.ihPreset===target&&(!preset.dataset.dpi||preset.dataset.dpi===String(dimensions?.dpi));
      if(preset.ariaPressed!==String(match))preset.ariaPressed=String(match);
    }
  };
  return {clear,group,mark};
}
