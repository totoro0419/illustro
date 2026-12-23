import {defaultWet,paintWet,type WetMode,type WetSettings} from './paint';

// A catalog record owns its physical settings; choosing it doesn't replace the
// current palette color, source layer or destination policy.
const recipes: {name:string;settings:WetSettings}[]=[];
function brush(name:string,mode:WetMode,size:number,strength:number,pigment:number,params:Partial<WetSettings>){
  recipes.push({name,settings:{...defaultWet,mode,size,strength,pigment,pickup:.3,retention:.5,load:.8,flat:0,fibres:0,...params}});
}
brush('透明水彩','water',28,.64,.48,{water:.78,edge:.42,grain:.18,pigmentInput:.22});
brush('不透明水彩','water',18,.94,.91,{water:.13,edge:.09,absorb:.18,diffusion:.24,grain:.12});
brush('淡彩','water',58,.37,.34,{water:.88,edge:.2,diffusion:.64,grain:.07,pigmentSpeed:-.14});
brush('にじみ水彩','water',40,.7,.55,{water:.92,diffusion:.98,edge:.22,absorb:.15,pickup:.82});
brush('水彩境界','water',24,.61,.61,{water:.68,diffusion:.2,edge:1,absorb:.29,grain:.14});
brush('水筆','water',22,.81,0,{water:.94,pigmentInput:0,diffusion:.73,pickup:.84,retention:.86,edge:0});
brush('乾燥水彩','water',16,.82,.82,{water:.08,grain:.79,absorb:.85,fibres:.47,load:.32,edge:.05});
brush('粒状水彩','water',36,.79,.64,{water:.67,grain:.94,paperScale:2,absorb:.56,diffusion:.55});
brush('平筆水彩','water',33,.79,.74,{flat:.8,fibres:.21,water:.43,waterInput:.17,edge:.15});
brush('色溜まり水彩','water',25,.79,.69,{water:.59,pigmentSpeed:-.48,pigmentInput:.2,edge:.8,load:.52});
brush('丸筆','oil',18,.87,.87,{thickness:.28,grain:.06,pigmentInput:.2});
brush('平筆','oil',30,.94,.84,{flat:.82,fibres:.35,grain:.04,thickness:.42});
brush('毛束筆','oil',24,.9,.78,{flat:.54,fibres:.95,thickness:.74,pigmentInput:.27,grain:.1});
brush('油彩筆','oil',28,.86,.64,{flat:.46,fibres:.6,pickup:.73,retention:.76,thickness:.88});
brush('ドライブラシ','oil',19,.85,.83,{flat:.56,fibres:.97,grain:.88,load:.22,absorb:.95});
brush('ペインティングナイフ','oil',42,1,.94,{flat:.97,thickness:.89,grain:.025,pickup:.09,fibres:.08});
brush('混色平筆','oil',31,.84,.37,{flat:.79,pickup:.91,retention:.75,fibres:.28,thickness:.34});
brush('アクリル筆','oil',20,.98,.97,{flat:.37,fibres:.17,thickness:.14,pickup:.06,grain:.02,load:1});
brush('粗塗り筆','oil',70,.92,.82,{flat:.62,paperScale:5,fibres:.75,grain:.52,thickness:.32,load:.53});
brush('盛り上げ筆','oil',22,.98,.9,{thickness:1,fibres:.61,grain:.1,flat:.17,load:1});
brush('指先','smudge',20,.79,0,{pickup:.6,retention:.48});
brush('柔らか指先','smudge',44,.42,0,{pickup:.37,retention:.27});
brush('引き伸ばし','smudge',12,.96,0,{pickup:.5,retention:.94,flat:.23});
brush('境界ぼかし','blur',26,.7,0,{diffusion:.38});
brush('毛束ぼかし','blur',32,.85,0,{fibres:.91,diffusion:.24,flat:.68});
brush('混色筆','mix',25,.76,.32,{pickup:.79,retention:.62,pigmentInput:.23,load:.54});
brush('色保持混色','mix',18,.89,.82,{pickup:.24,retention:.38,pigmentInput:.13,load:1});
brush('パステル','pastel',25,.84,.76,{grain:.76,absorb:.46,paperScale:2,flat:.28});
brush('オイルパステル','pastel',19,.94,.69,{grain:.43,absorb:.13,pickup:.73,retention:.61,flat:.43,fibres:.27});
brush('チョーク','pastel',29,.75,.97,{flat:.74,fibres:.17,grain:.88,absorb:.67,paperScale:1,load:.47});

export const wetPresets=recipes.map((recipe,i)=>({...recipe,id:'wet-'+String(i+1).padStart(2,'0'),
  category:i<10?'水彩':i<20?'厚塗り・油彩':'混色・パステル'}));
export function wetPixels(id:string,width:number,height:number){
  const recipe=wetPresets.find(p=>p.id===id)!;
  const pixels=new Uint8ClampedArray(width*height*4);
  const settings={...recipe.settings,color:[22,48,85],size:Math.min(height*.57,Math.max(3,recipe.settings.size*height/45))};
  const points=Array.from({length:41},(_,i)=>({x:width*(.09+.82*i/40),y:height*(.5-.21*Math.sin(i*Math.PI/20)),pressure:.35+.65*Math.sin(i*Math.PI/40),t:i*7}));
  if(settings.mode==='smudge'||settings.mode==='blur'||settings.pigment===0){
    // Sample pigment from a short ink stroke, keeping the surrounding pixels clear.
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const d=Math.hypot((x/width-.30)*4,(y/height-.32)*6);
      if(d<1)pixels.set([38,46,66,Math.round(255*Math.min(1,(1-d)*5))],(y*width+x)*4);
    }
  }
  const result=paintWet({destination:{pixels,area:{x:0,y:0,width,height}},settings,points,reference:null,selection:null,alphaLocked:false,offset:{x:0,y:0}});
  return result.pixels;
}
export function wetPreview(id:string,width:number,height:number):ImageData{
  const image=new ImageData(width,height);image.data.set(wetPixels(id,width,height));return image;
}
