// Durations are in milliseconds. CSS and the Web Animations API share one scale.
// quick = acknowledge, shift = local change, enter/exit = surfaces, travel = navigation.
export const motion=Object.freeze({
  quick:90,shift:220,enter:280,exit:200,travel:280,
  // Zero speed at both ends, including when two motion segments meet.
  settle:'cubic-bezier(.3,0,.3,1)',depart:'cubic-bezier(.36,.04,.64,1)',
  spring:'cubic-bezier(.28,.4,.32,1.06)'
});

let reduced:MediaQueryList|undefined;
const active=new Set<Animation>();
const channels=new WeakMap<Element,Map<string,Animation>>();
export function motionAllowed(){
  return typeof document!=='undefined'&&!document.documentElement.hasAttribute('data-illustro-reduced-motion')&&
    !(reduced??=matchMedia('(prefers-reduced-motion: reduce)')).matches;
}
export function installMotion(){
  const root=document.documentElement;
  for(const [name,value] of Object.entries(motion))
    root.style.setProperty('--motion-'+name,typeof value==='number'?value+'ms':value);
  const sync=()=>{
    if(!motionAllowed())for(const a of active)a.cancel();
  };
  (reduced??=matchMedia('(prefers-reduced-motion: reduce)')).addEventListener('change',sync);
  new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:['data-illustro-reduced-motion']});
}
export function cancelMotion(element:Element,key:string){
  const map=channels.get(element),current=map?.get(key);
  if(current){map!.delete(key);active.delete(current);current.cancel();}
}
// A component owns just its own channel, never all animations on an element.
// Leave native focus, display, history and pointer state to the component.
export function playMotion(element:Element,key:string,frames:Keyframe[],options:KeyframeAnimationOptions):Animation|undefined{
  cancelMotion(element,key);
  if(!motionAllowed()||!element.isConnected||typeof element.animate!=='function')return;
  let animation:Animation;
  try{animation=element.animate(frames,{id:'illustro-'+key,...options});}
  catch{return;} // Some engines lack pseudo-element animations.
  let map=channels.get(element);
  if(!map){map=new Map();channels.set(element,map);}
  map.set(key,animation);active.add(animation);
  const release=()=>{
    active.delete(animation);
    if(map.get(key)===animation)map.delete(key);
  };
  animation.addEventListener('finish',release,{once:true});
  animation.addEventListener('cancel',release,{once:true});
  return animation;
}

// Feedback on an existing mark must start and finish at its current pose.
// Repeated actions still commit immediately, without cutting a pulse short.
export function pulseMark(mark:Element,key:string,rest:Keyframe,peak:Keyframe){
  if(channels.get(mark)?.has(key))return;
  playMotion(mark,key,[
    {...rest,easing:motion.settle},{...peak,offset:.4,easing:motion.settle},rest
  ],{duration:motion.shift,composite:'add'});
}

export function glideMark(line:HTMLElement,dx:number,start:number,end:number,vertical=false){
  // The leading edge moves first. Both ends settle exactly on the static mark.
  const stretch=Math.min(14,Math.abs(dx)*.14);
  const axis=vertical?'Y':'X';
  const transform=(x:number,width:number)=>'translate'+axis+'('+x+'px) scale'+axis+'('+(width/end)+')';
  return playMotion(line,'underline',[
    {transform:transform(dx,start)},
    {transform:transform(dx*.5-stretch*.5,(start+end)*.5+stretch),offset:.5},
    {transform:transform(0,end)}
  ],{duration:motion.travel,easing:motion.settle});
}

// Give a new group a direction, without delaying the new state or its controls.
export function enterGroup(group:HTMLElement,direction=0){
  return playMotion(group,'group',[
    {opacity:.45,translate:direction?direction*9+'px 0':'0 5px'},
    {opacity:1,translate:'none'}
  ],{duration:motion.shift,easing:motion.settle});
}
