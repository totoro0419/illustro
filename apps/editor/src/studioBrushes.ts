import {createPreset,type FoundationPreset,type Mapping} from '@illustro/brush-rt';
import {deferResources} from './studioResources';
import {motif} from './brushMotifs';

type P=FoundationPreset;
type Studio=NonNullable<P['studio']>;
// Keep the editable slider maximum independent of the starting diameter.
type Size=readonly [diameter:number,sliderMax:number];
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
function recipe(category:string,slug:string,name:string,[size,sliderMax]:Size,purpose:string,o:Recipe):P{
 // Grit acquired a texture after release. Keep its original saved ID.
 const p=createPreset('illustro-'+(o.paper&&slug!=='grit'?'surface-':'')+slug+'-v1',name,{category,size,purpose,uiSizeRange:[.5,sliderMax],
   blend:category==='消しゴム'?'erase':'normal',opacity:o.opacity??1,flow:o.flow??1,
   paint:o.build?'build-up':'saturated',tip:{shape:o.shape??'round',aspect:o.aspect??1,
    angle:o.angle??0,direction:o.follow??false,hardness:o.edge??1},
   stabilization:{constant:o.correction??.23},spacing:{value:o.step??.075,maximum:4096},
   random:o.jitter??[],dynamics:o.dynamics??[]});
 if(o.width!=null){
  // Shape diameter only. Flow, pigment and texture respond independently.
  const curve:Mapping['curve']=category==='人物・髪'||o.studio?.mode==='bundle'
   ?[[0,0],[.2,.11],[.5,.49],[.8,.9],[1,1]]
   :category==='鉛筆・下描き'?[[0,0],[.2,.17],[.5,.55],[.8,.9],[1,1]]
   :category==='基本ペン'||category==='線画・特殊ペン'?[[0,0],[.2,.1],[.5,.46],[.8,.88],[1,1]]
   :[[0,0],[.2,.18],[.5,.58],[.8,.91],[1,1]];
  p.dynamics.push({...response('pressure','size',o.width,1),curve});
 }
 if(o.step && o.step>=1)p.renderer='stamp';
 if(o.studio?.mode==='bundle'&&o.fade){
  // Forced whole-stroke width would merge the individual strands.
  p.taper.size.start={mode:'ramp',unit:'distance',length:90*o.fade[0],minimum:.22,curve:linear};
  p.taper.size.end={mode:'release',unit:'distance',length:135*o.fade[1],minimum:.04,curve:linear};
 }else if(o.fade){
  // Forced fade deliberately ignores pressure. Default to a local taper while
  // keeping its original whole-stroke profile available on explicit request.
  p.forceFade={scope:'brush',enabled:false,start:o.fade[0],end:o.fade[1],minimum:.025,curve:linear};
  if(o.fade[0])p.taper.size.start={mode:'ramp',unit:'distance',length:45*o.fade[0],minimum:.24,curve:linear};
  p.taper.size.end={mode:'release',sampling:'adaptive',unit:'distance',length:36*o.fade[1],minimum:.06,curve:linear};
 }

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
   const resolution=sliderMax>64?128:64;
   r.head=motif(o.mask,0,resolution);
   if(o.studio?.mode==='dual')r.variant1=motif('grain',0,resolution);
   else if(o.studio&&o.studio.mode!=='ribbon'){
    r.variant1=motif(o.mask,1,resolution);r.variant2=motif(o.mask,2,resolution);
   }
  }
  if(o.paper)r.surface={...motif(o.paper,0,o.paper==='grit'?128:64),kind:'texture'};
  return r;
 });
}
export function studioBrushes(){
 const result:P[]=[];
 let group='基本ペン';
 function add(id:string,name:string,size:Size,purpose:string,opts:Recipe={}){
  result.push(recipe(group,id,name,size,purpose,opts))
 }
 add('comic','漫画ペン',[9,126],'鋭く抜ける漫画主線',{fade:[.08,.38],correction:.38,width:.04});
 add('gentle','柔らかペン',[8,108],'輪郭を少しぼかす',{edge:.6,width:.08,flow:.82});
 add('contrast','強弱ペン',[13,189],'軽い筆圧では細く、押し込むと一気に太く',{dynamics:[{...response('pressure','size',.04,1),curve:[[0,0],[.5,.21],[.78,.83],[1,1]]}]});
 add('school','スクールペン',[3.5,90],'曲がりを抑えた硬めの線',{width:.08,correction:.57});
 add('calligraphy','カリグラフィー',[18,234],'斜めのペン先で欧文を描く',{shape:'rect',aspect:.14,angle:-.72,step:.045});
 add('sumie','筆ペン',[17,252],'穂先を立てて払う',{width:.05,fade:[.09,.35],shape:'ellipse',aspect:.66,follow:true,angle:1.57,grain:.18});
 group='線画・特殊ペン';
 add('anime','アニメ線画',[4.5,90],'整った輪郭線',{width:.06,correction:.54,fade:[.05,.12]});
 add('roughink','ラフペン',[5.5,90],'輪郭にわずかなざらつき',{grain:.72,jitter:varied(.08,0,.07,0),width:.08,correction:.1});
 add('ink','インクペン',[6,90],'止めると濃くなるインク',{build:true,flow:.23,width:.05,dynamics:[response('velocity','flow',1,.25)]});
 add('pin','ミリペン',[1.6,90],'極細の図面と細部の描き込み',{edge:.92,opacity:.87,correction:.43});
 add('flatpen','平ペン',[13,171],'幅のある角形のペン先',{shape:'rect',aspect:.32,follow:true,angle:1.57,width:.08});
 add('glass','ガラスペン',[4,90],'描く距離に応じて薄くなる',{dynamics:[response('distance','opacity',1,.05)],width:.08});
 add('dryink','かすれペン',[15,198],'細かい欠けを含む乾いた線',{mask:'orb',studio:{mode:'dual',combine:'subtract'},grain:.84,step:.16,width:.08});
 add('parallel','平行線ペン',[14,171],'同時に二本の線を引く',{mask:'parallel',follow:true,step:.055});
 add('outline','袋文字ペン',[30,378],'空白を残して縁を描く',{mask:'outline',step:.06,follow:true});
 add('dots','点描ペン',[6,90],'均等な間隔の丸い点',{step:1.55});
 group='鉛筆・下描き';
 const shade=[response('pressure','flow',.32,1),response('pressure','grain',1.1,.64)];
 add('mechanical','シャープペン',[1.5,90],'硬い細芯',{width:.15,grain:.42,flow:.78});
 add('hardlead','硬質鉛筆',[3,90],'薄い細粒の下絵',{width:.15,grain:.7,flow:.51,scale:1.4,dynamics:shade});
 add('lead2b','2B鉛筆',[4.5,90],'線から陰影まで',{width:.11,grain:.85,paper:'rough',scale:65,dynamics:shade});
 add('lead6b','6B鉛筆',[9,135],'粗い粒を濃く重ねる',{grain:.98,paper:'rough',scale:142,build:true,flow:.24,edge:.77,width:.09});
 add('tilted','芯の側面',[30,396],'傾きで面を広げる',{shape:'ellipse',angle:-.61,aspect:.28,edge:.55,grain:.92,dynamics:[...shade,response('tilt','size',.47,1.45)]});
 add('sketch','ラフ鉛筆',[7,99],'速く描くほど細くなる下描き',{correction:.04,width:.12,grain:.88,dynamics:[response('velocity','size',1,.48)],edge:.52});
 add('colored','色鉛筆',[6,90],'軽い筆圧で色を塗り重ねる',{grain:.78,paper:'wash',scale:87,opacity:.7,flow:.12,build:true,width:.14,dynamics:shade});
 add('charcoal','木炭',[24,333],'荒れた黒い輪郭と紙の目',{shape:'rect',aspect:.58,grain:.94,scale:3.8,jitter:varied(.19,.1,.11,0),width:.13});
 group='基本塗り';
 add('solid','ベタ塗り',[66,873],'均一な不透明の下塗り');
 add('cel','アニメ塗り',[33,531],'鋭い陰影の角を作る',{width:.08,correction:.35});
 add('softpaint','ソフト塗り',[54,774],'縁だけ柔らかく塗る',{edge:.64,width:.2});
 add('chisel','平マーカー',[36,495],'平たい角形で広く着色',{shape:'rect',aspect:.37,follow:true,angle:1.57,opacity:.62});
 add('slant','斜めマーカー',[29,432],'斜めの角で面を切り取る',{shape:'rect',aspect:.22,angle:.69,opacity:.71,step:.025});
 add('layers','重ね塗りマーカー',[31,459],'薄く何度も塗る',{shape:'ellipse',aspect:.67,flow:.07,build:true,dynamics:shade});
 add('drymarker','かすれマーカー',[28,396],'インクの抜ける乾いた筋',{shape:'bristle',aspect:.74,follow:true,grain:.9,opacity:.77,dynamics:[response('distance','flow',1,.38)]});
 add('blend-edge','境界なじませ筆',[33,495],'色の境界を薄い往復塗りでつなぐ',{shape:'ellipse',aspect:.45,angle:1.57,follow:true,edge:.24,build:true,flow:.083,dynamics:shade});
 group='エアブラシ・陰影';
 function air(id:string,name:string,size:Size,description:string,o:Recipe){add(id,name,size,description,{edge:0,flow:.072,build:true,...o})}
 air('softair','ソフトエア',[136,1539],'広い範囲を弱く覆う',{flow:.025,dynamics:shade});
 air('hardair','ハードエア',[52,702],'中心をくっきり残す',{edge:.63,flow:.12,width:.22});
 air('spot','集中エア',[56,774],'鋭い中心からぼかす',{mask:'halo',step:.04,flow:.23});
 air('diffuse','拡散エア',[200,1800],'広く揺らぎながら薄く噴霧',{jitter:varied(.13,0,.16,0),flow:.02});
 air('particle','粒子エア',[74,900],'微細な粒を重ねる',{mask:'grain',jitter:varied(.16,3,.13,0),flow:.37});
 air('spray','スプレー',[80,954],'大粒の飛沫を散らす',{mask:'spray',step:.23,jitter:varied(.29,3,.23,0),flow:.88});
 air('flatair','平面エア',[90,1080],'幅広の楕円でぼかす',{shape:'ellipse',aspect:.28,angle:1.57,follow:true,step:.048});
 air('shadow','陰影エア',[108,1332],'筆圧に応じて陰影をつける',{width:.32,dynamics:[response('pressure','flow',.06,1)],edge:.18});
 air('radiant','発光エア',[89,1107],'柔らかい光の層を積む',{mask:'orb',flow:.13,step:.063,width:.28});
 group='人物・髪';
 function bundle(id:string,name:string,size:Size,strands:number,fade:[number,number],o:Recipe={}){
  add(id,name,size,'髪の流れに沿って払う',{studio:{mode:'bundle',strandModel:'continuous',strands},width:strands>=8?.065:.08,edge:.46,fade,...o})
 }
 bundle('fine-lock','細い毛束',[7,153],5,[.1,.52]);
 bundle('thick-lock','太い毛束',[22,441],8,[.13,.28],{edge:.66});
 bundle('wildhair','乱れ毛',[13,279],5,[.3,.4],{grain:.64,correction:.06,flow:.63});
 add('flyaway','後れ毛',[1.5,90],'毛先を長く抜く',{fade:[.14,.68],width:.08,opacity:.9});
 bundle('flowhair','髪の流れ',[32,666],13,[.15,.23],{flow:.48,edge:.42});
 bundle('shinehair','髪のハイライト',[20,441],9,[.45,.45],{flow:.64,opacity:.72,grain:.42});
 add('lashes','まつ毛',[5,99],'根元を太く、毛先を尖らせる',{width:.05,fade:[0,.86],correction:.15});
 bundle('brow','眉毛',[6,117],4,[.24,.47],{grain:.5,opacity:.75});
 add('skin','肌の質感',[58,711],'細かなそばかすと肌理',{mask:'freckle',opacity:.32,jitter:varied(.24,3,.13),step:.23});
 add('blush','頬の赤み',[117,1449],'頬の丸みに沿う淡い粒子',{shape:'ellipse',aspect:.65,grain:.49,edge:0,build:true,flow:.038,angle:-.27});
 // Motifs use separate geometry and color jitter. No random hue on line art.
 function stamp(id:string,name:string,size:Size,step:number,o:Recipe={}){
  add(id,name,size,group+'のアクセント',{mask:id,step,jitter:varied(),...o})
 }
 group='植物';
 function plant(id:string,name:string,size:Size,step:number,rotation:number,mode:Studio['mode']='random'){
  stamp(id,name,size,step,{studio:{mode},jitter:[...varied(.3,rotation,.1,.15),{target:'hue',amount:.018}]})
 }
 plant('grass','草',[52,639],.38,.18);
 plant('meadow','雑草',[69,828],.53,.31);
 plant('reeds','細長い草',[92,1089],.39,.14,'pressure');
 plant('leaf','葉',[29,369],.74,2,'sequence');
 plant('canopy','木の葉の集まり',[87,963],.6,3);
 stamp('branch','枝葉',[85,900],.91,{jitter:varied(.17,.42,.1)});
 stamp('pine','針葉樹',[106,1179],.59,{jitter:varied(.29,.11,.06),studio:{mode:'pingpong'}});
 stamp('petal','花びら',[23,288],.87,{jitter:varied(.48,3,.6)});
 stamp('blossom','小花',[24,261],1.1,{jitter:varied(.24,.85,.27)});
 stamp('sakura','桜',[40,477],1.05,{jitter:varied(.39,1,.48)});
 group='背景・自然';
 stamp('cloud','積雲',[132,1476],.27,{studio:{mode:'random'},opacity:.91,build:true});
 stamp('cirrus','薄雲',[188,1800],.14,{aspect:.2,opacity:.51,build:true,jitter:varied(.29,.08,.06)});
 stamp('smoke','煙',[95,1098],.17,{studio:{mode:'speed'},opacity:.33,build:true,jitter:varied(.41,3,.12)});
 stamp('fog','霧',[256,1800],.09,{aspect:.54,flow:.11,build:true});
 stamp('rock','岩肌',[83,972],.31,{grain:.45,scale:3});
 stamp('sand','土',[80,1008],.19,{grain:.83,scale:6,studio:{mode:'random'}});
 stamp('fine-sand','砂',[42,531],.15,{mask:'grain',jitter:varied(.22,3,.26)});
 stamp('ripple','水面',[86,972],.49,{aspect:.3,jitter:varied(.22,.04,.06)});
 stamp('wave','波',[112,1269],.36,{aspect:.6,follow:true,studio:{mode:'random'},jitter:varied(.24,.12,.09)});
 stamp('splash','水しぶき',[86,945],.66,{studio:{mode:'direction'},jitter:varied(.4,.55,.16)});
 group='光・天候';
 stamp('halo','光粒',[54,684],.23,{scatter:[.52,.36,3],build:true});
 stamp('bokeh','玉ぼけ',[71,828],.63,{jitter:varied(.48,0,.61),opacity:.67,build:true});
 stamp('star','星',[30,342],1.32);
 stamp('glint','きらめき',[58,648],1.1,{jitter:varied(.41,.45,.3)});
 stamp('sky','星空',[98,1116],.8,{studio:{mode:'random'},jitter:varied(.46,3,.35)});
 stamp('ray','光線',[144,1629],.36,{aspect:.056,angle:-.9,jitter:varied(.19,.02,.08)});
 stamp('rain','雨',[107,1188],.61,{jitter:varied(.22,.04,.25),studio:{mode:'random'}});
 stamp('snow','雪',[88,1080],.58,{jitter:varied(.42,3,.26),studio:{mode:'random'}});
 stamp('spark','火花',[50,621],.38,{jitter:varied(.49,1.6,.41),follow:true});
 stamp('flame','炎',[83,927],.22,{jitter:[...varied(.27,.22,.08),{target:'hue',amount:.04}],build:true});
 group='装飾';
 function ribbon(id:string,name:string,size:Size,aspect=1){
  stamp(id,name,size,.04,{studio:{mode:'ribbon'},aspect,follow:true,jitter:[]})
 }
 ribbon('lace','レース',[62,639]);
 ribbon('frill','フリル',[67,729]);
 ribbon('stitch','縫い目',[19,216]);
 ribbon('zipper','ファスナー',[34,396]);
 ribbon('chain','鎖',[46,540]);
 ribbon('rope','ロープ',[34,405],.78);
 stamp('pearl','真珠',[22,261],.97,{jitter:[]});
 ribbon('ribbon','リボン',[74,846],.65);
 ribbon('braid','三つ編み',[42,459]);
 stamp('gem','宝石',[40,450],1.04,{jitter:[],follow:true});
 group='紙・特殊質感';
 function surface(id:string,name:string,size:Size,scale:number,edge:number){
  add(id,name,size,'キャンバスに固定した繰り返し模様',{paper:id,grain:1,scale,edge})
 }
 surface('rough','粗い紙',[92,1035],192,.76);
 surface('wash','水彩紙',[87,1035],110,.48);
 surface('weave','キャンバス地',[90,1035],84,.83);
 surface('linen','布',[98,1035],140,.94);
 surface('dots','ハーフトーン',[96,1035],101,1);
 add('grit','砂目',[84,1008],'粒の大きな紙目',{grain:.97,paper:'grit',scale:132,edge:.54});
 add('noise','ノイズ',[85,1089],'細かなざらつき',{grain:1,scale:1,edge:.89});
 stamp('crack','ひび割れ',[70,720],.74,{studio:{mode:'random'}});
 stamp('inkdrop','インク飛沫',[67,792],.79,{studio:{mode:'random'},jitter:varied(.55,3,.45)});
 surface('cross','クロスハッチング',[99,1035],152,.86);
 group='消しゴム';
 add('precision-erase','細部消しゴム',[4,90],'細い角を削る',{shape:'rect',aspect:.39,angle:-.54});
 add('pen-erase','筆圧消しゴム',[40,585],'筆圧で太さを変える',{width:.04});
 add('lead-erase','鉛筆消しゴム',[14,189],'紙目を残す',{grain:.75,edge:.69,width:.15});
 add('putty-erase','練り消しゴム',[42,558],'押す強さで薄くする',{dynamics:shade,opacity:.41,edge:.43,grain:.57});
 add('air-erase','エア消しゴム',[132,1539],'広い範囲を少しずつ消す',{build:true,flow:.041,edge:0});
 add('wash-erase','水彩消しゴム',[70,855],'紙の凹凸に色を残す',{paper:'wash',scale:81,grain:.98,opacity:.77,edge:.26});
 add('hair-erase','毛束消しゴム',[25,450],'髪や草に筋を描く',{studio:{mode:'bundle',strandModel:'continuous',strands:8},width:.08,edge:.74});
 add('dry-erase','かすれ消しゴム',[58,774],'不規則な消し跡を残す',{mask:'sand',step:.11,jitter:varied(.2,3,.11,0)});
 return result;
}
