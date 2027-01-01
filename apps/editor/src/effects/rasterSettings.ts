import {validateLayerMask,type PixelLayerMask} from '@illustro/core';
import {readCurve,type CurvePoint} from './toneCurve';
import {validateEffectResource,type EffectResource} from './imageEffectResources';

export type Parameter=Readonly<{label:string;min:number;max:number;step:number;initial:number}>;
export type EffectDefinition=Readonly<{id:string;label:string;parameters:readonly Parameter[]}>;
const number=(label:string,min:number,max:number,initial:number,step=1):Parameter=>({label,min,max,initial,step});
const flag=(label:string,initial=0)=>number(label,0,1,initial);
const color=(label:string,initial:number)=>number(label,0,0xffffff,initial);
const coefficient=(label:string,initial=0)=>number(label,-300,300,initial);
const radius=number('半径（px）',0,64,4);
const alpha=flag('元の透明度を保つ',1);
export const neighborhoodEffects={
  gaussian:{id:'FX-116',label:'ガウスぼかし',parameters:[radius,alpha]},
  box:{id:'FX-117',label:'ボックスぼかし',parameters:[number('横半径（px）',0,128,4),number('縦半径（px）',0,128,4),flag('縦横を連動',1),alpha]},
  motion:{id:'FX-118',label:'移動ぼかし',parameters:[number('距離（px）',0,256,14),number('角度（°）',-180,180,0),flag('片方向'),alpha]},
  radial:{id:'FX-119',label:'放射ぼかし',parameters:[number('量',0,100,20),number('中心 X（%）',0,100,50),number('中心 Y（%）',0,100,50),flag('回転（オフでズーム）'),number('中心を保護（%）',0,100,8)]},
  lens:{id:'FX-120',label:'レンズぼかし',parameters:[number('最大半径（px）',0,48,12),number('焦点の位置・深度（%）',0,100,50),
    number('焦点付近を保つ幅（%）',0,100,20),number('絞りの辺数（0: 円、3〜12: 多角形）',0,12,6),number('絞りの角度（°）',-180,180,0)]},
  sharpen:{id:'FX-121',label:'シャープ',parameters:[number('強さ（%）',0,300,50),number('細かさ（px）',1,8,1),number('強い輪郭を保護（%）',0,100,50)]},
  unsharp:{id:'FX-122',label:'アンシャープマスク',parameters:[number('強さ（%）',0,300,60),radius,number('しきい値',0,255,5),flag('明るさだけ',1)]},
  highPass:{id:'FX-123',label:'細部を抽出（High Pass）',parameters:[radius,number('中間の明るさ',0,255,128),flag('元の画像に重ねる')]},
  noise:{id:'FX-124',label:'ノイズ',parameters:[number('量',0,100,12),flag('色付き'),flag('中央に集中する分布'),number('粒の大きさ（px）',1,24,1),number('模様の番号',0,1000000,1)]},
  median:{id:'FX-125',label:'メディアン・ごみ取り',parameters:[number('ごみの半径（px）',1,5,2),number('色・不透明度の差のしきい値',0,255,18),flag('孤立した点だけを除く',1)]},
} as const satisfies Record<string,EffectDefinition>;
export const toneEffects={
  brightness:{id:'FX-101',label:'明るさ・コントラスト',parameters:[number('明るさ',-100,100,0),number('コントラスト',-100,100,0),flag('明るさだけを調整')]},
  levels:{id:'FX-102',label:'レベル',parameters:[number('入力 黒',0,254,0),number('入力 白',1,255,255),number('中間の明るさ',.1,5,1,.01),number('出力 黒',0,255,0),number('出力 白',0,255,255),number('成分（0: RGB、1: 赤、2: 緑、3: 青）',0,3,0)]},
  curves:{id:'FX-103',label:'トーンカーブ',parameters:[number('成分（0: RGB、1: 赤、2: 緑、3: 青）',0,3,0),
    number('暗部 入力',1,253,64),number('暗部 出力',0,255,64),number('中間 入力',2,254,128),number('中間 出力',0,255,128),
    number('明部 入力',3,254,192),number('明部 出力',0,255,192)]},
  exposure:{id:'FX-104',label:'露出',parameters:[number('露出（EV）',-8,8,0,.1),number('黒の位置',-.5,.5,0,.01),number('ガンマ',.1,5,1,.05)]},
  hue:{id:'FX-105',label:'色相・彩度・明度',parameters:[number('色相（°）',-180,180,0),number('彩度',-100,100,0),number('明度',-100,100,0),flag('色を統一する')]},
  vibrance:{id:'FX-106',label:'自然な彩度',parameters:[number('自然な彩度',-100,100,0),number('全体の彩度',-100,100,0)]},
  balance:{id:'FX-107',label:'カラーバランス',parameters:[number('暗部（1）・中間（2）・明部（3）',1,3,2),number('シアン ↔ 赤',-100,100,0),number('マゼンタ ↔ 緑',-100,100,0),number('黄 ↔ 青',-100,100,0),flag('元の明るさを保つ',1)]},
  temperature:{id:'FX-108',label:'色温度・色かぶり',parameters:[number('冷たい ↔ 暖かい',-100,100,0),number('マゼンタ ↔ 緑',-100,100,0)]},
  grayscale:{id:'FX-109',label:'白黒',parameters:[coefficient('赤の明るさ'),coefficient('黄の明るさ'),coefficient('緑の明るさ'),
    coefficient('シアンの明るさ'),coefficient('青の明るさ'),coefficient('マゼンタの明るさ'),flag('色を付ける'),color('色',0xa97c50)]},
  mixer:{id:'FX-110',label:'チャンネルミキサー',parameters:[coefficient('出力赤 ← 赤',100),coefficient('出力赤 ← 緑'),coefficient('出力赤 ← 青'),coefficient('出力赤の加算'),
    coefficient('出力緑 ← 赤'),coefficient('出力緑 ← 緑',100),coefficient('出力緑 ← 青'),coefficient('出力緑の加算'),
    coefficient('出力青 ← 赤'),coefficient('出力青 ← 緑'),coefficient('出力青 ← 青',100),coefficient('出力青の加算'),flag('赤の出力を白黒にする')]},
  selective:{id:'FX-111',label:'選択色補正',parameters:[number('対象色（1〜6: 赤・黄・緑・シアン・青・マゼンタ、7〜9: 中立・白・黒）',1,9,1),
    number('シアン',-100,100,0),number('マゼンタ',-100,100,0),number('黄',-100,100,0),number('黒',-100,100,0),flag('絶対値で補正')]},
  invert:{id:'FX-112',label:'色を反転',parameters:[flag('明るさだけを反転'),flag('透明度も反転')]},
  posterize:{id:'FX-113',label:'階調を減らす',parameters:[number('段階数',2,32,4),flag('明るさだけを階調化'),flag('格子状のディザを加える')]},
  threshold:{id:'FX-114',label:'二値化',parameters:[number('しきい値',0,255,128),number('明度（0）または赤・緑・青（1〜3）',0,3,0),color('暗い側の色',0),color('明るい側の色',0xffffff)]},
  lut:{id:'FX-115',label:'LUT（色変換表）',parameters:[]},
  mosaic:{id:'FX-126',label:'モザイク',parameters:[number('ブロックの幅（px）',1,256,12),number('ブロックの高さ（px）',1,256,12),flag('縦横を連動',1),number('格子の開始 X（px）',-256,256,0),number('格子の開始 Y（px）',-256,256,0),flag('中心色を使う（オフで平均色）')]},
  offset:{id:'FX-127',label:'オフセット',parameters:[number('横に移動（px）',-8192,8192,0),number('縦に移動（px）',-8192,8192,0),number('端の処理（0: 循環、1: 透明、2: 端の色）',0,2,0),flag('作品の縦横の半分を移動')]},
  displace:{id:'FX-128',label:'画像で位置をずらす',parameters:[number('赤で横にずらす（px）',-512,512,20),number('緑で縦にずらす（px）',-512,512,20),
    number('端の処理（0: 循環、1: 透明、2: 端の色）',0,2,0),flag('参照画像を繰り返す')]},
  halftone:{id:'FX-129',label:'網点・スクリーントーン',parameters:[number('点の間隔（px）',2,128,12),number('網点の角度（°）',-180,180,45),color('点の色',0x212536),flag('点以外を透明にする',1)]},
  edges:{id:'FX-130',label:'輪郭検出・線画抽出',parameters:[number('検出しきい値',0,254,30),number('線の強さ（%）',1,300,100),color('線の色',0x212536),flag('線以外を透明にする',1)]},
  recolor:{id:'FX-131',label:'線画の色を変える',parameters:[color('線の色',0x263550),flag('明るい画素を透明にする'),number('線と判定する明るさ',0,255,200)]},
  outline:{id:'FX-132',label:'縁取り',parameters:[number('幅（px）',1,64,4),color('縁の色',0x202a4b),flag('内側に付ける'),number('縁の濃さ（%）',0,100,100)]},
  shadow:{id:'FX-133',label:'影',parameters:[number('横のずれ（px）',-256,256,6),number('縦のずれ（px）',-256,256,6),
    radius,color('影の色',0x141722),flag('内側に付ける'),number('影の濃さ（%）',0,100,60)]},
  glow:{id:'FX-134',label:'光彩',parameters:[radius,color('光の色',0xffddb0),flag('内側に付ける'),number('光の濃さ（%）',0,100,75)]},
  overlay:{id:'FX-135',label:'色・グラデーション・模様を重ねる',parameters:[number('模様（0: 単色、1: グラデーション、2: 縞）',0,2,0),
    color('色1',0x879cf5),color('色2',0xffb0da),number('角度（°）',-180,180,0),number('縞の幅（px）',1,256,12),number('重ねる濃さ（%）',0,100,60)]},
  emboss:{id:'FX-136',label:'エンボス',parameters:[number('光の角度（°）',-180,180,45),number('距離（px）',1,24,2),number('深さ（%）',0,300,100),flag('元の色を残す')]},

} as const satisfies Record<string,EffectDefinition>;
const center=[number('中心 X（%）',0,100,50),number('中心 Y（%）',0,100,50)];
const direction=number('方向（°）',-180,180,-45);
const light=number('明るさの境界',0,254,165);
const ink=[number('幅（px）',1,32,1),flag('白地の暗い線')];
export const finishingEffects={
  bloom:{id:'FX-137',label:'ブルーム',parameters:[number('光の強さ（%）',0,300,135),number('広がり（px）',1,256,36),light]},
  fringe:{id:'FX-138',label:'色収差',parameters:[number('ずれ（px）',0,96,5),number('角度（°）',-180,180,0),...center,flag('放射状',1)]},
  rays:{id:'FX-139',label:'光芒',parameters:[number('長さ（%）',0,100,55),number('強さ（%）',0,300,145),light,...center]},
  bokeh:{id:'FX-140',label:'玉ぼけ',parameters:[number('半径（px）',1,192,28),light,number('密度（%）',1,100,60)]},
  vignette:{id:'FX-141',label:'周辺減光',parameters:[number('強さ（%）',0,100,65),number('開始位置（%）',0,99,32),...center]},
  glitch:{id:'FX-142',label:'グリッチ',parameters:[number('ずれ（px）',0,256,28),number('帯の幅（px）',1,96,7),number('頻度（%）',0,100,35),number('模様の番号',0,65535,1)]},
  rimLight:{id:'FX-143',label:'逆光',parameters:[direction,color('光の色',0xffdc95),number('幅（px）',1,96,8)]},
  aerial:{id:'FX-144',label:'空気遠近',parameters:[number('方向（°）',-180,180,-90),number('開始位置（%）',0,99,15),color('空気の色',0xc9def4),number('濃度（%）',0,100,70)]},
  thicken:{id:'FX-145',label:'太線化',parameters:ink},
  thin:{id:'FX-146',label:'細線化',parameters:ink},
} as const satisfies Record<string,EffectDefinition>;
export const rasterEffects={...neighborhoodEffects,...toneEffects,...finishingEffects};
export type RasterEffect=keyof typeof rasterEffects;
export const effectBlends=['normal','multiply','screen','difference'] as const;
export type EffectBlend=typeof effectBlends[number];
export type EffectStep=Readonly<{kind:RasterEffect;values:readonly number[];strength:number;enabled:boolean;resource?:EffectResource;
  curve?:readonly CurvePoint[];mask?:PixelLayerMask;blend?:EffectBlend}>;
export function newEffect(kind:RasterEffect):EffectStep{
  return {kind,values:rasterEffects[kind].parameters.map(p=>p.initial),strength:100,enabled:true};
}
export function readEffectSteps(input:unknown):EffectStep[]|null{
  if(!Array.isArray(input)||!input.length||input.length>8)return null;
  const steps:EffectStep[]=[];
  for(const step of input){
    if(!step||typeof step!=='object'||!Object.hasOwn(rasterEffects,step.kind)||
      typeof step.enabled!=='boolean'||!Number.isFinite(step.strength)||step.strength<0||step.strength>100)return null;
    const kind=step.kind as RasterEffect,parameters=rasterEffects[kind].parameters;
    if(!Array.isArray(step.values)||step.values.length!==parameters.length||
      !parameters.every((p,i)=>Number.isFinite(step.values[i])&&step.values[i]>=p.min&&step.values[i]<=p.max&&
        Math.abs((step.values[i]-p.min)/p.step-Math.round((step.values[i]-p.min)/p.step))<1e-5))return null;
    const resourceKind=kind==='lut'?'colorTable':kind==='displace'||kind==='lens'?'displacement':null;
    const resource=resourceKind&&step.resource!==undefined?validateEffectResource(step.resource,resourceKind):null;
    if(step.resource!==undefined&&!resource||resourceKind&&kind!=='lens'&&step.enabled&&step.strength>0&&!resource)return null;
    const curve=step.curve===undefined?null:kind==='curves'?readCurve(step.curve):null;
    if(step.curve!==undefined&&!curve)return null;
    let mask;
    try{mask=validateLayerMask(step.mask);}catch{return null;}
    if(mask&&mask.shape!=='pixels')return null;
    const blend=step.blend;
    if(blend!==undefined&&!effectBlends.includes(blend))return null;
    steps.push({kind,values:[...step.values],strength:step.strength,enabled:step.enabled,...(resource?{resource}:{}),
      ...(curve?{curve}:{}),...(mask?{mask}:{}),...(blend?{blend}:{})});
  }
  return steps;
}
