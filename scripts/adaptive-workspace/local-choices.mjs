// Run on a clean production-style profile. --before records the old brush route.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);url.hash='home';
const before=process.argv.includes('--before');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
 args:['--enable-unsafe-swiftshader','--disable-gpu','--disable-dev-shm-usage']});
const page=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true,locale:'ja-JP',reducedMotion:'reduce'});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(15000);
const $=s=>page.locator(s),tap=s=>$(s).tap(),key=k=>page.keyboard.press(k);
const panel=()=>$('#rightDock').getAttribute('data-panel');
const chosen=()=>$('#brush').inputValue();
const round='foundation-round-pen',g='foundation-g-pen';
const preset=id=>'#quickBrush [data-preset="'+id+'"]';
const rect=async s=>{
 const r=await $(s).boundingBox();assert(r,s);
 return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height};
};
const position=async (button,popup)=>{
 const a=await rect(button),b=await rect(popup),v=page.viewportSize();
 const dx=Math.abs(a.x-b.x)-(a.w+b.w)/2,dy=Math.abs(a.y-b.y)-(a.h+b.h)/2;
 assert(Math.max(dx,dy)>=-1&&Math.max(dx,dy)<=9,JSON.stringify({button,a,b}));
 assert(b.x>=b.w/2&&b.y>=b.h/2&&b.x+b.w/2<=v.width+1&&b.y+b.h/2<=v.height+1,JSON.stringify({popup,v,b}));
};
const stroke=async offset=>{
 const {x,y}=await rect('#canvas');
 const previous=await $('#canvas').getAttribute('data-revision-id');
 await page.mouse.move(x-25,y+offset);await page.mouse.down();
 await page.mouse.move(x+24,y+offset+5,{steps:5});await page.mouse.up();
 await page.waitForFunction(id=>document.getElementById('canvas').dataset.revisionId!==id,previous);
};
const layers=async()=>{
 assert.equal(await panel(),'layers');
 assert(await $('#rightDock.open').isVisible());
};
try{
 await page.goto(url.href);
 await tap('#ihStart');await tap('#ihNewCreate');
 await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
 if(process.argv.includes('--left')){
   await page.getByLabel('左利き用に左右を入れ替える').evaluate(el=>{if(!el.checked)el.click();});
   assert(await $('body.workspace-left-handed').isVisible());
 }
 await tap('#studioLayerTarget');await layers();
 const a=await rect('#studioBrush');
 await tap('#studioBrush');
 const option=before?'.brush-catalog [data-brush-id="'+round+'"]':preset(round);
 await $(option).waitFor();
 const b=await rect(option);
 if(!before)await position('#studioBrush','#quickBrush');
 await tap(option);
 await stroke(0);
 assert.equal(await chosen(),round);
 console.log('1280×800',a,b,'center distance',Math.round(Math.hypot(b.x-a.x,b.y-a.y)),'px. Dock after stroke',await panel());
 if(!before){
   await layers();
   await tap('#studioBrush');
   await tap('#quickBrush [data-section=all]');
   assert.equal(await $('#quickBrush [data-preset]').count(),150);
   await tap('#quickBrush [data-section=recent]');
   assert(await $(preset(round)).isVisible());
   await tap('#quickBrush [data-section=basic]');
   await key('Escape');
   assert(!await $('#quickBrush').isVisible());
   assert(await $('#studioBrush').evaluate(el=>el===document.activeElement));
   await layers();
   await tap('#studioBrush');await stroke(14);
   assert(!await $('#quickBrush').isVisible());
   await tap('#sizeNumber');await stroke(-90);
   assert(!await $('#studioNumberPad').isVisible());
   const color=()=>$('#studioColor').getAttribute('aria-label');
   const primary=await color();
   await tap('#studioColor');await position('#studioColor','#quickColor');
   await $('#quickColor input').press('Home');
   assert.notEqual(await color(),primary);
   await key('Escape');assert.equal(await color(),primary);await layers();
   await tap('#studioColor');await $('#quickColor input').press('Home');
   await $('#quickColor .quick-sv').tap({position:{x:180,y:32}});
   assert.notEqual(await color(),primary);assert(!await $('#quickColor').isVisible());
   await stroke(-15);await layers();
   await tap('#studioColor');await tap('#quickColor .quick-swatches button:first-child');
   assert.equal(await color(),primary);await layers();
   await tap('#studioBrush');await tap(preset('wet-01'));await layers();
   assert.equal(await chosen(),'wet-01');
   await tap('#erase');await tap('#paint');
   assert.equal(await chosen(),'wet-01');await layers();
   await tap('#studioBrush');await tap(preset(g));
   await tap('#selection');await layers();
   assert.deepEqual(await $('.selection-shortcuts [data-quick-shape]:visible').evaluateAll(buttons=>buttons.map(b=>b.dataset.quickShape)),
     ['autoShape','rectangle','ellipse','lasso','polygon','magnetic']);
   await tap('#selectionMethod');await position('#selectionMethod','#quickSelection');
   await key('Escape');
   await tap('[data-quick-shape=ellipse]');
   await page.waitForSelector('[data-quick-shape=ellipse][aria-pressed=true]');
   await layers();
   await tap('#quickSelectAll');
   await $('.combine-shortcuts button:visible').first().waitFor();
   await tap('#studioSelection [data-command=clear]');
   await tap('#smartFill');await layers();
   assert.equal(await $('#fillChoices button:visible').count(),5);
   await tap('#fillChoices [data-command=lasso]');await layers();
   await page.waitForSelector('#fillChoices [data-command=lasso][aria-pressed=true]');
   await tap('#fillSettings');
   assert.equal(await panel(),'documentBox');
   await tap('#paint');await tap('#studioColor');await tap('#quickColorPanel');await $('#colorHex').waitFor();
   await tap('#studioBrush');await tap('#quickBrushSettings');await $('#rightDock.with-workspace-details').waitFor();
   await tap('#brushSave');
   const user=await chosen();assert.notEqual(user,g);
   await tap('#studioBrush');await tap('#quickBrush [data-section=all]');
   assert.equal(await $('#quickBrush [data-preset]').count(),151);
   await tap(preset(user));
   assert.equal(await chosen(),user);
   await tap('#studioBrush');await tap('#quickBrush [data-section=basic]');await tap(preset(round));
   console.log('Brush, color, wet return, selection, fill and detail routes OK');
   for(const [width,height] of [[1440,900],[820,1180],[390,844],[844,390],[320,568]]){
     await page.setViewportSize({width,height});
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     const phone=width<680||height<=500;
     if(phone)await tap('#studioLayerTarget');
     await tap('#studioBrush');await position('#studioBrush','#quickBrush');
     const id=await chosen()===round?g:round;
     await tap(preset(id));
     assert.equal(await chosen(),id);
     if(phone){
       await stroke(Math.round(width/15));
       assert(!await $('#rightDock.open').isVisible());
       await tap('#studioLayerTarget');
       await tap('#studioColor');await position('#studioColor','#quickColor');
       await $('#quickColor .quick-sv').tap({position:{x:100,y:44}});
       await stroke(-Math.round(width/16));
       assert(!await $('#rightDock.open').isVisible());
       await tap('#studioColor');await tap('#quickColorPanel');await $('#colorHex').waitFor();await tap('#sheetClose');
     }else{
       await tap('#studioColor');await position('#studioColor','#quickColor');await key('Escape');
     }
     console.log(width,height,'OK');
   }
 }
 assert.deepEqual(errors,[]);
}finally{
 if(process.env.CHOICES_SHOT)await page.screenshot({path:process.env.CHOICES_SHOT});
 await browser.close();
}
