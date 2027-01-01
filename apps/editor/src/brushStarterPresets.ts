import {studioBrushes} from './studioBrushes';
import {compilePreset,validateFoundation,type FoundationPreset,type Mapping} from '@illustro/brush-rt';

function diameter(min:number,curve:Mapping['curve']):Mapping{
 return {source:'pressure',target:'size',mode:'multiply',min,max:1,curve};
}
const pencilCurve:Mapping['curve']=[[0,0],[.2,.17],[.5,.55],[.8,.9],[1,1]];

/** Tune only the fresh editor catalog. The engine's reference brushes, work
 * drafts, custom copies and the presets embedded in recorded strokes are kept. */
export function standardBrushes(foundations:readonly FoundationPreset[]):FoundationPreset[]{
 const base=foundations.map(source=>{
  const p=structuredClone(source);
  switch(p.id){
   case 'foundation-g-pen':
    p.size=10;
    p.dynamics[0]=diameter(.03,[[0,0],[.2,.1],[.5,.46],[.8,.9],[1,1]]);
    // The optional forced profile computes width solely from path length.
    // Leave it selectable, and use pressure plus a local taper by default.
    if(p.forceFade)p.forceFade.enabled=false;
    p.taper.size.start.length=5;
    p.taper.size.end={mode:'release',sampling:'adaptive',unit:'distance',length:12,minimum:.06,curve:[[0,0],[.6,.75],[1,1]]};
    break;
   case 'foundation-round-pen':
    p.size=2.8;p.dynamics[0]=diameter(.07,[[0,0],[.2,.15],[.5,.5],[.8,.91],[1,1]]);break;
   case 'foundation-technical':p.size=3;break;
   case 'foundation-marker':p.size=80;break;
   case 'foundation-pencil':p.size=3;p.dynamics[0]=diameter(.12,pencilCurve);break;
   case 'foundation-hard-eraser':p.size=80;break;
   case 'foundation-soft-eraser':p.size=96;break;
  }
  return p;
 });
 return [...base,...additionalBrushes(base)];
}

export function additionalBrushes(foundations:readonly FoundationPreset[]):FoundationPreset[]{
 const clone=(baseId:string,id:string,name:string,category:string,purpose:string,change:(p:FoundationPreset)=>void)=>{
  const base=foundations.find(p=>p.id===baseId);
  if(!base)throw Error('基準ブラシが見つかりません: '+baseId);
  const p=structuredClone(base);p.id=id;p.name=name;p.category=category;p.purpose=purpose;
  change(p);
  validateFoundation(p);
  compilePreset(p,{forceFadeGeometry:'adaptive-v1'});
  return p;
 };
 return [
  clone('foundation-round-pen','illustro-fine-liner-v1','細線ペン','基本ペン','細い線画や細部を描くための丸ペンの設定。',
   p=>{p.size=1.2;p.uiSizeRange=[.25,24];p.pressure.smoothing=.17;p.stabilization.constant=.2;
    p.dynamics[0]=diameter(.08,[[0,0],[.2,.19],[.5,.58],[.8,.92],[1,1]]);}),
  clone('foundation-pencil','illustro-soft-pencil-v1','柔らかい鉛筆','鉛筆・下描き','少し太く、薄い紙の質感で下描きをする鉛筆の設定。',
   p=>{p.size=8;p.uiSizeRange=[.3,160];p.flow=.7;p.tip.hardness=.65;p.texture.paper.strength=.7;
    p.dynamics[0]=diameter(.11,pencilCurve);}),
  clone('foundation-marker','illustro-opaque-marker-v1','濃い塗りマーカー','基本塗り','不透明に近い色を広く塗るマーカーの設定。',p=>{p.size=45;p.uiSizeRange=[1,500];p.opacity=.9;}),
  clone('foundation-technical','illustro-airbrush-v1','エアブラシ','エアブラシ・陰影','柔らかいぼかしや、色を少しずつ重ねるためのブラシ。',
   p=>{
    p.size=72;p.uiSizeRange=[4,1400];p.renderer='stamp';p.paint='build-up';
    p.tip.hardness=0;p.flow=.05;p.spacing.value=.08;
   }),
  ...studioBrushes()
 ];
}
