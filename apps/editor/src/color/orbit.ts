import {uiLocale} from '../ui/language';
import {clamp,hex,hsvToRgb} from './model';
import {ORBIT_WHEEL,orbitHueRegion,orbitHueAtPoint} from './orbitGeometry';

/**
 * Orbit hue selector: a deliberately light Canvas2D rendering of a tilted, thick
 * HSV wheel. The displayed hue travels under the front marker when dragged
 * horizontally (front arc) or by tracing the upper arc clockwise/counterclockwise.
 * Color stays in the shared ForegroundColor model.
 */
export function installOrbitPicker(root:HTMLElement,options:{
 getHue:()=>number;
 onPreview:(h:number,s:number,v:number)=>void;
 getSv:()=>{s:number;v:number};
 begin:()=>void;
 commit:()=>void;
 cancel:()=>void;
}){
 const wheel=root.querySelector<HTMLCanvasElement>('#colorOrbitWheel')!;
 const front=root.querySelector<HTMLCanvasElement>('#colorOrbitWheelFront')!;
 const plane=root.querySelector<HTMLElement>('#colorOrbitPlane')!;
 const point=root.querySelector<HTMLElement>('#colorOrbitSvMarker')!;
 type Drag={id:number;part:'wheel'|'plane';mode:'slide'|'rotate'|'sv';
  startX:number;startY:number;startHue:number;lastAngle:number;angleTravel:number;
  traceCount:number;wasOnRing:boolean;arcOffset:number;arcSwitchTravel:number;
  startedAt:number;tapX:number;tapY:number;maxDistance:number;};
 let hue=options.getHue(),frame=0,drag:Drag|null=null;
 const radius=ORBIT_WHEEL;
 // Reuse the spectrum in circular coordinates. Clipping happens before
 // scaling, so the two rims retain their independent aspect ratios.
 let spectrum:CanvasGradient|undefined,painted=NaN;
 const sideStops=Array.from({length:37},(_,i)=>({
  t:(1-Math.cos(i*Math.PI/36))/2,offset:90-i*5
 }));
 function drawBand(ctx:CanvasRenderingContext2D){
  const {cx,cy,outerX,outerY,innerX,innerY,depth}=radius;
  const side=ctx.createLinearGradient(cx-outerX,0,cx+outerX,0);
  for(const {t,offset} of sideStops)side.addColorStop(t,hex(hsvToRgb(hue+offset,.82,.53)));
  ctx.beginPath();ctx.ellipse(cx,cy+depth,outerX,outerY,0,0,Math.PI);
  ctx.ellipse(cx,cy,outerX,outerY,0,Math.PI,0,true);
  ctx.closePath();ctx.fillStyle=side;ctx.fill();
  ctx.save();ctx.beginPath();
  ctx.ellipse(cx,cy,outerX,outerY,0,0,Math.PI*2);
  ctx.moveTo(cx+innerX,cy);ctx.ellipse(cx,cy,innerX,innerY,0,0,Math.PI*2);
  ctx.clip('evenodd');
  ctx.save();
  ctx.translate(cx,cy);ctx.scale((outerX+innerX)/2,(outerY+innerY)/2);
  ctx.rotate(-hue*Math.PI/180);
  if(!spectrum){
   spectrum=ctx.createConicGradient(Math.PI/2,0,0);
   for(let i=0;i<=6;i++)spectrum.addColorStop(i/6,hex(hsvToRgb(i*60,1,1)));
  }
  ctx.fillStyle=spectrum;ctx.fillRect(-2,-2,4,4);ctx.restore();
  // The caller adds lighting inside the same clip, then restores.
 }
 let pending:PointerEvent|undefined;
 function render(){
  const sample=pending;pending=undefined;
  if(sample)update(sample);
  frame=0;
  if(!root.isConnected||root.hidden)return;
  const bound=wheel.getBoundingClientRect();
  if(bound.width<5)return;
  const dpr=Math.min(window.devicePixelRatio||1,2.5),w=Math.max(1,Math.round(bound.width*dpr)),h=Math.max(1,Math.round(bound.height*dpr));
  if(painted===hue&&wheel.width===w&&wheel.height===h&&front.width===w&&front.height===h)return;
  if(wheel.width!==w||wheel.height!==h){wheel.width=w;wheel.height=h;}
  const ctx=wheel.getContext('2d',{alpha:true});if(!ctx)return;
  ctx.setTransform(w/radius.width,0,0,h/radius.height,0,0);ctx.clearRect(0,0,radius.width,radius.height);
  // Ground shadow and the darker front-facing thickness establish depth.
  ctx.beginPath();ctx.ellipse(160,91,146,53,0,0,Math.PI*2);
  ctx.ellipse(160,91,97,31,0,0,Math.PI*2);
  // The cast shadow is ring-shaped. Never fill the hole with a flat gray disk:
  // the SV diamond must remain visibly joined through the transparent opening.
  ctx.fillStyle='rgba(44,57,76,.13)';ctx.fill('evenodd');
  drawBand(ctx);
  const shading=ctx.createLinearGradient(0,20,0,135);
  shading.addColorStop(0,'rgba(255,255,255,.24)');
  shading.addColorStop(.45,'rgba(255,255,255,.03)');
  shading.addColorStop(1,'rgba(15,30,53,.19)');
  ctx.fillStyle=shading;ctx.fillRect(0,0,320,150);
  ctx.restore();
  // Thin rims make the 3D effect legible without ornamental decoration.
  ctx.strokeStyle='rgba(31,48,67,.28)';ctx.lineWidth=1.2;
  ctx.beginPath();ctx.ellipse(radius.cx,radius.cy,radius.outerX,radius.outerY,0,0,Math.PI*2);ctx.stroke();
  ctx.beginPath();ctx.ellipse(radius.cx,radius.cy,radius.innerX,radius.innerY,0,0,Math.PI*2);ctx.stroke();
  // Front marker is fixed: drag the wheel left/right to move the spectrum.
  ctx.save();ctx.shadowColor='rgba(15,26,37,.55)';ctx.shadowBlur=4;
  ctx.fillStyle='#fff';ctx.strokeStyle='#28384b';ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(151,109);ctx.lineTo(169,109);ctx.lineTo(160,129);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
  // Full wheel remains in the rear; copy only the nearer half OVER the SV.
  // This is one actual hue render plus a tiny GPU-independent canvas copy.
  if(front.width!==w||front.height!==h){front.width=w;front.height=h;}
  const fctx=front.getContext('2d',{alpha:true});if(!fctx)return;
  fctx.setTransform(1,0,0,1,0,0);fctx.clearRect(0,0,w,h);
  const split=Math.round(radius.cy*h/radius.height);
  fctx.drawImage(wheel,0,split,w,h-split,0,split,w,h-split);
  painted=hue;
 }
 const request=()=>{if(!frame)frame=requestAnimationFrame(render);};
 // Coordinate helpers always use painted geometry, not the canvas's rectangular box.
 const wheelPoint=(e:PointerEvent)=>{
  const b=wheel.getBoundingClientRect();
  return {x:(e.clientX-b.left)*radius.width/b.width,y:(e.clientY-b.top)*radius.height/b.height};
 };
 const planeLocal=(e:PointerEvent)=>{
  const b=plane.getBoundingClientRect(),side=b.width/Math.SQRT2;
  // Invert the same clockwise 45° CSS rotation used by Classic.
  const dx=e.clientX-b.left-b.width/2,dy=e.clientY-b.top-b.height/2;
  return {s:.5+(dx+dy)/(Math.SQRT2*side),v:1-(.5+(-dx+dy)/(Math.SQRT2*side))};
 };
 const ellipseAngle=(x:number,y:number)=>{
  // Normalize the ellipse before measuring angles so a dragged finger follows
  // the physical 3D wheel rather than an unrelated horizontal slider.
  return Math.atan2((y-radius.cy)/radius.outerY,(x-radius.cx)/radius.outerX);
 };
 function reflect(h:number,s:number,v:number){
  hue=h;
  point.style.left=(clamp(s)*100)+'%';
  point.style.top=((1-clamp(v))*100)+'%';
  plane.style.setProperty('--pure',hex(hsvToRgb(hue,1,1)));
  wheel.setAttribute('aria-valuenow',String(Math.round(hue)%360));
  wheel.setAttribute('aria-valuetext',uiLocale()==='en-US'?'Hue '+Math.round(hue)+' degrees':'色相 '+Math.round(hue)+'度');
  if(painted!==hue)request();
 }
 function previewHue(next:number){
  const sv=options.getSv();
  options.onPreview((next%360+360)%360,sv.s,sv.v);
 }
 // A gesture is owned by its initial control until release, even if the
 // finger crosses the other surface. Routing on the parent in capture phase
 // avoids the rotated diamond stealing touches from the upper hue ring.
 root.addEventListener('pointerdown',e=>{
  if(drag!==null||!e.isPrimary||e.button!==0)return;
  const target=e.target instanceof Element?e.target:null;
  const {x,y}=wheelPoint(e);
  // Geometry is authoritative. SVG hit paths are retained for touch-action
  // negotiation, but CSS stacking and SVG hit-test differences must never
  // steal a painted hue pixel for SV or turn a visible SV pixel into hue.
  // A ring gesture starts on the painted SVG path only. The upper arc is
  // physically BEHIND SV; its overlapped portion must not steal SV input.
  // The near/front arc is always above SV and receives priority.
  const frontHit=!!target?.closest('#colorOrbitFrontArc');
  const backHit=!!target?.closest('#colorOrbitTopArc');
  const ringRegion=frontHit?'slide':backHit?'rotate':null;
  const sv=planeLocal(e);
  const hitSv=ringRegion===null&&(
   (!!target&&plane.contains(target))||
   (sv.s>=0&&sv.s<=1&&sv.v>=0&&sv.v<=1&&
    orbitHueRegion(x,y)===null)
  );
  if(ringRegion===null&&!hitSv)return;
  // Capture the initial operation until release, including crossovers.
  // Empty space remains available for workspace scrolling.
  const mode=ringRegion??'sv';
  const angle=ringRegion!==null?ellipseAngle(x,y):0;
  drag={id:e.pointerId,part:ringRegion!==null?'wheel':'plane',mode,
   startX:e.clientX,startY:e.clientY,startHue:options.getHue(),lastAngle:angle,
   angleTravel:0,traceCount:0,wasOnRing:true,arcOffset:0,arcSwitchTravel:0,
   startedAt:performance.now(),tapX:x,tapY:y,maxDistance:0};
  root.dataset.orbitGesture=mode;
  options.begin();
  root.setPointerCapture(e.pointerId);
  if(mode==='sv')previewPlane(e);
  e.preventDefault();
 },{capture:true});
 const previewPlane=(e:PointerEvent)=>{
  const {s,v}=planeLocal(e);
  options.onPreview(options.getHue(),clamp(s),clamp(v));
 };
 // Once movement is visible the gesture must never turn back into a tap.
 const slop=(e:PointerEvent)=>e.pointerType==='touch'?4:2;
 const update=(e:PointerEvent)=>{
  if(!drag||drag.id!==e.pointerId)return;
  drag.maxDistance=Math.max(drag.maxDistance,Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY));
  if(drag.mode==='sv'){previewPlane(e);return;}
  // Use the actual elliptical polar angle. A finger may cross the SV plane
  // AFTER starting on hue, without ever handing ownership to SV.
  // Ignore the singularity very close to the ellipse center: one stray
  // sample there must not spin the wheel by 180 degrees.
  const position=wheelPoint(e);
  const angle=ellipseAngle(position.x,position.y);
  const distance=Math.hypot((position.x-radius.cx)/radius.outerX,(position.y-radius.cy)/radius.outerY);
  if(distance>=.25){
   if(drag.wasOnRing){
    const step=Math.atan2(Math.sin(angle-drag.lastAngle),Math.cos(angle-drag.lastAngle));
    drag.angleTravel+=step;
   }
   drag.lastAngle=angle;
   drag.wasOnRing=true;
  }else{
   drag.wasOnRing=false;
  }
  if(drag.mode==='slide'){
   const horizontalHue=drag.startHue+(e.clientX-drag.startX)*1.15;
   // A horizontal drag remains the familiar front slider. If the pointer
   // instead follows the elliptical circumference, graduate to rotation.
   // Require real curved motion on the painted band, not diagonal jitter.
   const onBand=orbitHueRegion(position.x,position.y)!==null;
   if(onBand&&distance>.55)drag.traceCount++;
   else drag.traceCount=0;
   const dy=Math.abs(e.clientY-drag.startY),arc=Math.abs(drag.angleTravel);
   if(drag.traceCount>=3&&dy>5&&arc>.34){
    drag.mode='rotate';
    root.dataset.orbitGesture='rotate';
    drag.arcSwitchTravel=drag.angleTravel;
    // Preserve live color at the transition; dissipate the offset across
    // a quarter turn. One full circular lap still returns to its first hue.
    const angularHue=drag.startHue-drag.angleTravel*180/Math.PI;
    drag.arcOffset=((horizontalHue-angularHue+540)%360)-180;
   }else{
    previewHue(horizontalHue);return;
   }
  }
  // Clockwise screen-space tracing increases the ellipse angle; the spectrum
  // rotates right when hue decreases. Supports multiple uninterrupted turns
  // and reversals, even while passing across the SV diamond.
  // The correction peaks at the handoff. Bound its support on both
  // sides so retracing the arc reaches exactly the starting hue, even
  // when the switch took less than a quarter turn.
  const direction=Math.sign(drag.arcSwitchTravel);
  const fromSwitch=(drag.angleTravel-drag.arcSwitchTravel)*direction;
  const fade=fromSwitch<0
   ?Math.max(0,1+fromSwitch/Math.abs(drag.arcSwitchTravel))
   :Math.max(0,1-fromSwitch/(Math.PI/2));
  previewHue(drag.startHue-drag.angleTravel*180/Math.PI+drag.arcOffset*fade);
 };
 root.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  drag.maxDistance=Math.max(drag.maxDistance,Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY));
  if(drag.part==='wheel'&&drag.maxDistance<=slop(e))return;
  // Sample and paint in the SAME frame, even on high-rate pen input.
  pending=e;request();
 });
 root.addEventListener('pointerup',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const maxDistance=Math.max(drag.maxDistance,Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY));
  pending=undefined;
  // Short tap = choose the color ALREADY displayed beneath the finger.
  // Drag = preserve existing back-arc rotation, front slide and full-lap
  // tracing. Never turn a slight touch jitter into a wheel rotation.
  const tap=drag.part==='wheel'&&performance.now()-drag.startedAt<=400&&
   maxDistance<=slop(e);
  if(tap)previewHue(orbitHueAtPoint(drag.startHue,drag.tapX,drag.tapY));
  else if(drag.part==='plane'||maxDistance>slop(e))update(e);
  drag=null;options.commit();
 });
 root.addEventListener('pointercancel',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  pending=undefined;drag=null;options.cancel();
 });
 root.addEventListener('lostpointercapture',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  pending=undefined;drag=null;options.cancel();
 });
 wheel.addEventListener('keydown',e=>{
  const step=e.key==='ArrowRight'||e.key==='ArrowUp'?1:e.key==='ArrowLeft'||e.key==='ArrowDown'?-1:e.key==='PageUp'?10:e.key==='PageDown'?-10:null;
  if(step===null&&e.key!=='Home'&&e.key!=='End')return;
  e.preventDefault();options.begin();
  previewHue(e.key==='Home'?0:e.key==='End'?359:options.getHue()+step!);
  options.commit();
 });
 const observer=new ResizeObserver(request);observer.observe(wheel);
 return {reflect,request,destroy:()=>{observer.disconnect();if(frame)cancelAnimationFrame(frame);}};
}
