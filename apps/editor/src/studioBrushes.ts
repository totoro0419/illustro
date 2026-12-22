import {createPreset,type FoundationPreset,type Mapping} from '@illustro/brush-rt';
import {deferResources} from './studioResources';
import {motif} from './brushMotifs';

type P=FoundationPreset;
type Studio=NonNullable<P['studio']>;
type Recipe={
 width?:number; flow?:number; opacity?:number; edge?:number; shape?:string; aspect?:number;
 angle?:number; follow?:boolean; mask?:string; step?:number; grain?:number; paper?:string;
 scale?:number; build?:boolean; fade?:[number,number]; correction?:number;
 jitter?:P['random']; dynamics?:Mapping[]; studio?:Studio; scatter?:[number,number,number];
};
const linear=[[0,0],[1,1]] as const;
function response(source:Mapping['source'],target:Mapping['target'],min:number,max:number):Mapping{
 return {source,target,min:Math.min(min,max),max:Math.max(min,max),mode:'multiply',curve:min>max?[[0,1],[1,0]]:linear}
}
function varied(size=.3,rotation=.35,position=.12,value=.08):P['random']{
 return [{target:'size',amount:size},{target:'rotation',amount:rotation},{target:'position',amount:position},{target:'value',amount:value}]
}
function recipe(category:string,slug:string,name:string,size:number,purpose:string,o:Recipe):P{
 const p=createPreset('illustro-'+(o.paper?'surface-':'')+slug+'-v1',name,{category,size,purpose,uiSizeRange:[.5,Math.min(1800,Math.max(size*9,90))],
   blend:category==='消しゴム'?'erase':'normal',opacity:o.opacity??1,flow:o.flow??1,
   paint:o.build?'build-up':'saturated',tip:{shape:o.shape??'round',aspect:o.aspect??1,
    angle:o.angle??0,direction:o.follow??false,hardness:o.edge??1},
   stabilization:{constant:o.correction??.23},spacing:{value:o.step??.075,maximum:4096},
   random:o.jitter??[],dynamics:o.dynamics??[]});
 if(o.width!=null)p.dynamics.push(response('pressure','size',o.width,1));
 if(o.step && o.step>=1)p.renderer='stamp';
 if(o.studio?.mode==='bundle'&&o.fade){
  // Forced whole-stroke width would merge the individual strands.
  p.taper.size.start={mode:'ramp',unit:'distance',length:90*o.fade[0],minimum:.22,curve:linear};
  p.taper.size.end={mode:'release',unit:'distance',length:135*o.fade[1],minimum:.04,curve:linear};
 }else if(o.fade)p.forceFade={scope:'brush',enabled:true,start:o.fade[0],end:o.fade[1],minimum:.025,curve:linear};

 if(o.mask){
  p.tip.shape='mask';p.tip.resource='head';
 }
 if(o.grain){
  if(!o.mask&&!o.shape&&!o.jitter&&!o.build&&!o.studio)p.renderer='sweep';
  Object.assign(p.texture.paper,{strength:o.grain,scale:o.scale??2,aa:true});
  if(o.paper){p.texture.paper.kind='image';p.texture.paper.resource='surface'}
 }
 if(o.scatter)Object.assign(p.scatter,{enabled:true,radius:o.scatter[0],particleSize:o.scatter[1],density:o.scatter[2]});
 if(o.studio){
  p.renderer='stamp';p.studio=o.studio;
 }
 if(!o.mask&&!o.paper)return p;
 return deferResources(p,()=>{
  const r:P['resources']={};
  if(o.mask){
   r.head=motif(o.mask);
   if(o.studio?.mode==='dual')r.variant1=motif('grain');
   else if(o.studio&&o.studio.mode!=='ribbon'){
    r.variant1=motif(o.mask,1);r.variant2=motif(o.mask,2);
   }
  }
  if(o.paper)r.surface={...motif(o.paper),kind:'texture'};
  return r;
 });
}
export function studioBrushes(){
 const result:P[]=[];
 let group='基本ペン';
 function add(id:string,name:string,size:number,purpose:string,opts:Recipe={}){
  result.push(recipe(group,id,name,size,purpose,opts))
 }
 add('comic','漫画ペン',14,'鋭く抜ける漫画主線',{fade:[.08,.38],correction:.38,width:.16});
 add('gentle','柔らかペン',12,'輪郭を少しぼかす',{edge:.6,width:.28,flow:.82});
 add('contrast','強弱ペン',21,'軽い筆圧では細く、押し込むと一気に太く',{dynamics:[{...response('pressure','size',.04,1),curve:[[0,0],[.5,.21],[.78,.83],[1,1]]}]});
 add('school','スクールペン',5,'曲がりを抑えた硬めの線',{width:.65,correction:.57});
 add('calligraphy','カリグラフィー',26,'斜めのペン先で欧文を描く',{shape:'rect',aspect:.14,angle:-.72,step:.045});
 add('sumie','筆ペン',28,'穂先を立てて払う',{width:.09,fade:[.09,.35],shape:'ellipse',aspect:.66,follow:true,angle:1.57,grain:.18});
 group='線画・特殊ペン';
 add('anime','アニメ線画',7,'整った輪郭線',{width:.42,correction:.54,fade:[.05,.12]});
 add('roughink','ラフペン',8,'輪郭にわずかなざらつき',{grain:.72,jitter:varied(.08,0,.07,0),width:.45,correction:.1});
 add('ink','インクペン',10,'止めると濃くなるインク',{build:true,flow:.23,width:.5,dynamics:[response('velocity','flow',1,.25)]});
 add('pin','ミリペン',2.2,'極細の図面と細部の描き込み',{edge:.92,opacity:.87,correction:.43});
 add('flatpen','平ペン',19,'幅のある角形のペン先',{shape:'rect',aspect:.32,follow:true,angle:1.57,width:.4});
 add('glass','ガラスペン',6,'描く距離に応じて薄くなる',{dynamics:[response('distance','opacity',1,.05)],width:.7});
 add('dryink','かすれペン',22,'細かい欠けを含む乾いた線',{mask:'orb',studio:{mode:'dual',combine:'subtract'},grain:.84,step:.16,width:.52});
 add('parallel','平行線ペン',19,'同時に二本の線を引く',{mask:'parallel',follow:true,step:.055});
 add('outline','袋文字ペン',42,'空白を残して縁を描く',{mask:'outline',step:.06,follow:true});
 add('dots','点描ペン',9,'均等な間隔の丸い点',{step:1.55});
 group='鉛筆・下描き';
 const shade=[response('pressure','flow',.32,1),response('pressure','grain',1.1,.64)];
 add('mechanical','シャープペン',2,'硬い細芯',{width:.77,grain:.42,flow:.78});
 add('hardlead','硬質鉛筆',4,'薄い細粒の下絵',{width:.56,grain:.7,flow:.51,scale:1.4,dynamics:shade});
 add('lead2b','2B鉛筆',7,'線から陰影まで',{width:.42,grain:.85,paper:'rough',scale:65,dynamics:shade});
 add('lead6b','6B鉛筆',15,'粗い粒を濃く重ねる',{grain:.98,paper:'rough',scale:142,build:true,flow:.24,edge:.77,width:.38});
 add('tilted','芯の側面',44,'傾きで面を広げる',{shape:'ellipse',angle:-.61,aspect:.28,edge:.55,grain:.92,dynamics:[...shade,response('tilt','size',.47,1.45)]});
 add('sketch','ラフ鉛筆',11,'速く描くほど細くなる下描き',{correction:.04,width:.32,grain:.88,dynamics:[response('velocity','size',1,.48)],edge:.52});
 add('colored','色鉛筆',10,'軽い筆圧で色を塗り重ねる',{grain:.78,paper:'wash',scale:87,opacity:.7,flow:.12,build:true,width:.58,dynamics:shade});
 add('charcoal','木炭',37,'荒れた黒い輪郭と紙の目',{shape:'rect',aspect:.58,grain:.94,scale:3.8,jitter:varied(.19,.1,.11,0),width:.4});
 group='基本塗り';
 add('solid','ベタ塗り',97,'均一な不透明の下塗り');
 add('cel','アニメ塗り',59,'鋭い陰影の角を作る',{width:.09,correction:.35});
 add('softpaint','ソフト塗り',86,'縁だけ柔らかく塗る',{edge:.64,width:.44});
 add('chisel','平マーカー',55,'平たい角形で広く着色',{shape:'rect',aspect:.37,follow:true,angle:1.57,opacity:.62});
 add('slant','斜めマーカー',48,'斜めの角で面を切り取る',{shape:'rect',aspect:.22,angle:.69,opacity:.71,step:.025});
 add('layers','重ね塗りマーカー',51,'薄く何度も塗る',{shape:'ellipse',aspect:.67,flow:.07,build:true,dynamics:shade});
 add('drymarker','かすれマーカー',44,'インクの抜ける乾いた筋',{shape:'bristle',aspect:.74,follow:true,grain:.9,opacity:.77,dynamics:[response('distance','flow',1,.38)]});
 add('blend-edge','境界なじませ筆',55,'色の境界を薄い往復塗りでつなぐ',{shape:'ellipse',aspect:.45,angle:1.57,follow:true,edge:.24,build:true,flow:.083,dynamics:shade});
 group='エアブラシ・陰影';
 function air(id:string,name:string,size:number,description:string,o:Recipe){add(id,name,size,description,{edge:0,flow:.072,build:true,...o})}
 air('softair','ソフトエア',171,'広い範囲を弱く覆う',{flow:.025,dynamics:shade});
 air('hardair','ハードエア',78,'中心をくっきり残す',{edge:.63,flow:.12,width:.41});
 air('spot','集中エア',86,'鋭い中心からぼかす',{mask:'halo',step:.04,flow:.23});
 air('diffuse','拡散エア',240,'広く揺らぎながら薄く噴霧',{jitter:varied(.13,0,.16,0),flow:.02});
 air('particle','粒子エア',100,'微細な粒を重ねる',{mask:'grain',jitter:varied(.16,3,.13,0),flow:.37});
 air('spray','スプレー',106,'大粒の飛沫を散らす',{mask:'spray',step:.23,jitter:varied(.29,3,.23,0),flow:.88});
 air('flatair','平面エア',120,'幅広の楕円でぼかす',{shape:'ellipse',aspect:.28,angle:1.57,follow:true,step:.048});
 air('shadow','陰影エア',148,'筆圧に応じて陰影をつける',{width:.55,dynamics:[response('pressure','flow',.06,1)],edge:.18});
 air('radiant','発光エア',123,'柔らかい光の層を積む',{mask:'orb',flow:.13,step:.063,width:.54});
 group='人物・髪';
 function bundle(id:string,name:string,size:number,strands:number,fade:[number,number],o:Recipe={}){
  add(id,name,size,'髪の流れに沿って払う',{studio:{mode:'bundle',strands},width:.26,edge:.46,fade,...o})
 }
 bundle('fine-lock','細い毛束',17,5,[.1,.52]);
 bundle('thick-lock','太い毛束',49,8,[.13,.28],{edge:.66});
 bundle('wildhair','乱れ毛',31,5,[.3,.4],{grain:.64,correction:.06,flow:.63});
 add('flyaway','後れ毛',3.2,'毛先を長く抜く',{fade:[.14,.68],width:.18,edge:.71});
 bundle('flowhair','髪の流れ',74,13,[.15,.23],{flow:.48,edge:.42});
 bundle('shinehair','髪のハイライト',49,9,[.45,.45],{flow:.64,opacity:.72,grain:.42});
 add('lashes','まつ毛',11,'根元を太く、毛先を尖らせる',{width:.17,fade:[0,.86],correction:.15});
 bundle('brow','眉毛',13,4,[.24,.47],{grain:.5,opacity:.75});
 add('skin','肌の質感',79,'細かなそばかすと肌理',{mask:'freckle',opacity:.32,jitter:varied(.24,3,.13),step:.23});
 add('blush','頬の赤み',161,'頬の丸みに沿う淡い粒子',{shape:'ellipse',aspect:.65,grain:.49,edge:0,build:true,flow:.038,angle:-.27});
 // Motifs use separate geometry and color jitter. No random hue on line art.
 function stamp(id:string,name:string,size:number,step:number,o:Recipe={}){
  add(id,name,size,group+'のアクセント',{mask:id,step,jitter:varied(),...o})
 }
 group='植物';
 function plant(id:string,name:string,size:number,step:number,rotation:number,mode:Studio['mode']='random'){
  stamp(id,name,size,step,{studio:{mode},jitter:[...varied(.3,rotation,.1,.15),{target:'hue',amount:.018}]})
 }
 plant('grass','草',71,.38,.18);
 plant('meadow','雑草',92,.53,.31);
 plant('reeds','細長い草',121,.39,.14,'pressure');
 plant('leaf','葉',41,.74,2,'sequence');
 plant('canopy','木の葉の集まり',107,.6,3);
 stamp('branch','枝葉',100,.91,{jitter:varied(.17,.42,.1)});
 stamp('pine','針葉樹',131,.59,{jitter:varied(.29,.11,.06),studio:{mode:'pingpong'}});
 stamp('petal','花びら',32,.87,{jitter:varied(.48,3,.6)});
 stamp('blossom','小花',29,1.1,{jitter:varied(.24,.85,.27)});
 stamp('sakura','桜',53,1.05,{jitter:varied(.39,1,.48)});
 group='背景・自然';
 stamp('cloud','積雲',164,.27,{studio:{mode:'random'},opacity:.91,build:true});
 stamp('cirrus','薄雲',227,.14,{aspect:.2,opacity:.51,build:true,jitter:varied(.29,.08,.06)});
 stamp('smoke','煙',122,.17,{studio:{mode:'speed'},opacity:.33,build:true,jitter:varied(.41,3,.12)});
 stamp('fog','霧',298,.09,{aspect:.54,flow:.11,build:true});
 stamp('rock','岩肌',108,.31,{grain:.45,scale:3});
 stamp('sand','土',112,.19,{grain:.83,scale:6,studio:{mode:'random'}});
 stamp('fine-sand','砂',59,.15,{mask:'grain',jitter:varied(.22,3,.26)});
 stamp('ripple','水面',108,.49,{aspect:.3,jitter:varied(.22,.04,.06)});
 stamp('wave','波',141,.36,{aspect:.6,follow:true,studio:{mode:'random'},jitter:varied(.24,.12,.09)});
 stamp('splash','水しぶき',105,.66,{studio:{mode:'direction'},jitter:varied(.4,.55,.16)});
 group='光・天候';
 stamp('halo','光粒',76,.23,{scatter:[.52,.36,3],build:true});
 stamp('bokeh','玉ぼけ',92,.63,{jitter:varied(.48,0,.61),opacity:.67,build:true});
 stamp('star','星',38,1.32);
 stamp('glint','きらめき',72,1.1,{jitter:varied(.41,.45,.3)});
 stamp('sky','星空',124,.8,{studio:{mode:'random'},jitter:varied(.46,3,.35)});
 stamp('ray','光線',181,.36,{aspect:.056,angle:-.9,jitter:varied(.19,.02,.08)});
 stamp('rain','雨',132,.61,{jitter:varied(.22,.04,.25),studio:{mode:'random'}});
 stamp('snow','雪',120,.58,{jitter:varied(.42,3,.26),studio:{mode:'random'}});
 stamp('spark','火花',69,.38,{jitter:varied(.49,1.6,.41),follow:true});
 stamp('flame','炎',103,.22,{jitter:[...varied(.27,.22,.08),{target:'hue',amount:.04}],build:true});
 group='装飾';
 function ribbon(id:string,name:string,size:number,aspect=1){
  stamp(id,name,size,.04,{studio:{mode:'ribbon'},aspect,follow:true,jitter:[]})
 }
 ribbon('lace','レース',71);
 ribbon('frill','フリル',81);
 ribbon('stitch','縫い目',24);
 ribbon('zipper','ファスナー',44);
 ribbon('chain','鎖',60);
 ribbon('rope','ロープ',45,.78);
 stamp('pearl','真珠',29,.97,{jitter:[]});
 ribbon('ribbon','リボン',94,.65);
 ribbon('braid','三つ編み',51);
 stamp('gem','宝石',50,1.04,{jitter:[],follow:true});
 group='紙・特殊質感';
 function surface(id:string,name:string,scale:number,edge:number){
  add(id,name,115,'キャンバスに固定した繰り返し模様',{paper:id,grain:1,scale,edge})
 }
 surface('rough','粗い紙',192,.76);
 surface('wash','水彩紙',110,.48);
 surface('weave','キャンバス地',84,.83);
 surface('linen','布',140,.94);
 surface('dots','ハーフトーン',101,1);
 add('grit','砂目',112,'粒の大きな紙目',{grain:.97,scale:6,edge:.54});
 add('noise','ノイズ',121,'細かなざらつき',{grain:1,scale:1,edge:.89});
 stamp('crack','ひび割れ',80,.74,{studio:{mode:'random'}});
 stamp('inkdrop','インク飛沫',88,.79,{studio:{mode:'random'},jitter:varied(.55,3,.45)});
 surface('cross','クロスハッチング',152,.86);
 group='消しゴム';
 add('precision-erase','細部消しゴム',6,'細い角を削る',{shape:'rect',aspect:.39,angle:-.54});
 add('pen-erase','筆圧消しゴム',65,'筆圧で太さを変える',{width:.04});
 add('lead-erase','鉛筆消しゴム',21,'紙目を残す',{grain:.75,edge:.69,width:.57});
 add('putty-erase','練り消しゴム',62,'押す強さで薄くする',{dynamics:shade,opacity:.41,edge:.43,grain:.57});
 add('air-erase','エア消しゴム',171,'広い範囲を少しずつ消す',{build:true,flow:.041,edge:0});
 add('wash-erase','水彩消しゴム',95,'紙の凹凸に色を残す',{paper:'wash',scale:81,grain:.98,opacity:.77,edge:.26});
 add('hair-erase','毛束消しゴム',50,'髪や草に筋を描く',{studio:{mode:'bundle',strands:8},width:.36,edge:.74});
 add('dry-erase','かすれ消しゴム',86,'不規則な消し跡を残す',{mask:'sand',step:.11,jitter:varied(.2,3,.11,0)});
 return result;
}
