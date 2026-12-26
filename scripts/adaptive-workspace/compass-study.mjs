// COMPASS_STUDY=1 node scripts/adaptive-workspace/portrait.mjs <base> <out>
// Draw, fill and transform a transparent dial over a separate paper layer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createCanvas,loadImage} from '@napi-rs/canvas';
export async function compassStudy({p,$,click,lasso,lines,add,paint,oval,shot,png,ready,opening,color,doc,edit,out}){
 const navy='1D3145',coral='DA513D',gold='D7A364',aqua='378288',cream='FCF3DC';
 const point=(radius,step)=>[320+radius*Math.sin(step*Math.PI/4),320-radius*Math.cos(step*Math.PI/4)];
 const at=(r,i)=>point(r,i).map(v=>v.toFixed(2)).join(' ');
 const bytes=name=>fs.readFileSync(out+'/'+name+'.png');
 await lasso();
 await paint('E7E3D6','M0 0 H640 V640 H0');
 await paint(navy,oval(320,320,274));await paint(cream,oval(320,320,268));
 await paint(gold,oval(320,320,245));await paint(cream,oval(320,320,240));
 await add();await click('#paint');
 const outline=Array.from({length:16},(_,n)=>(n?'L':'M')+at(n%2?90:n%4?166:227,n/2)).join(' ')+' L320 85';
 await lines(navy,outline);
 for(let i=0;i<8;i++)await lines(navy,'M'+at(i%2?167:228,i)+' L'+at(22,i));
 await lines(navy,oval(320,320,43),oval(320,320,22));
 const pos=async(x,y)=>{
   const b=await doc.boundingBox(),z=parseFloat(await $('#studioZoom').textContent())/100;
   return [b.x+b.width/2+(x-320)*z,b.y+b.height/2+(y-320)*z];
 };
 const tap=async(x,y)=>{const q=await pos(x,y);await edit(()=>p.mouse.click(...q));};
 await click('#smartFill');await click('#fillMode');await click('#fillChoices [data-command=single]');
 const checks=[];
 for(const [i,c] of [coral,gold,aqua,navy,aqua,gold,aqua,navy].entries()){
   const [x,y]=point(80,i+.5);await color(c);await tap(x,y);checks.push([x,y,c]);
 }
 await color(coral);await tap(320,320);checks.push([320,320,coral],[10,10,'E7E3D6'],[320,64,cream]);
 await png('dial');
 const canvas=createCanvas(640,640),g=canvas.getContext('2d');
 g.drawImage(await loadImage(bytes('dial')),0,0);
 for(const [x,y,code] of checks){
   const pixel=Array.from(g.getImageData(Math.round(x),Math.round(y),1,1).data);
   const expected=code.match(/../g).map(h=>parseInt(h,16));
   assert(expected.every((v,i)=>Math.abs(v-pixel[i])<=1),JSON.stringify({x,y,expected,pixel}));
 }
 await click('#selection');await click('#quickSelectAll');await click('[data-command=transform]:visible');
 await p.waitForSelector('[data-edit-panel=transform] .transform-active-only:visible');
 await click('[aria-label="座標・補間・吸着"]:visible');
 for(const [label,value] of [['角度（°）','18'],['横の倍率','0.94']]){
   await p.getByLabel(label,{exact:true}).filter({visible:true}).first().click();
   for(const digit of value)await click('#studioNumberPad [data-key="'+digit+'"]');
   await click('#studioNumberPad [data-key=ok]');
 }
 await shot('preview');
 await edit(()=>p.locator('[data-edit-panel=transform] button:visible').filter({hasText:/^確定$/}).first().click());
 const clear='[aria-label="選択を解除"]:visible';
 if(await p.isVisible(clear))await click(clear);
 await click('#paint');await png('Meridian');assert(!bytes('dial').equals(bytes('Meridian')));
 await edit(()=>click('#undo'));await png('undone');assert(bytes('dial').equals(bytes('undone')));
 await edit(()=>click('#redo'));await png('redone');assert(bytes('Meridian').equals(bytes('redone')));
 await p.waitForSelector('#saveState[data-autosave-pending=false]',{state:'attached'});
 await click('#home');await p.waitForSelector('#ihContinue');await p.reload();await click('#ihContinue');await ready();await opening();
 await png('reopened');assert(bytes('Meridian').equals(bytes('reopened')));
}
