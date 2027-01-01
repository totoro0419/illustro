// Test the real interaction routes. Only isolate time on the animations sampled below.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  const click=selector=>page.locator(selector).click();
  await page.addInitScript(()=>{
    const native=Element.prototype.animate;
    window.seen=[];
    Element.prototype.animate=function(frames,options){
      const animation=native.call(this,frames,options);
      const name=animation.id;
      if(name==='illustro-transform-shape'){
        const x=t=>{
          animation.pause();animation.currentTime=t;
          return this.getPointAtLength(0).x;
        };
        const d=animation.effect.getTiming().duration;
        window.outline=[x(0),x(.2*d),x(d-1)];
        animation.currentTime=0;animation.play();
      }
      if(name.startsWith('illustro-'))window.seen.push({name:name.slice(9),id:this.id||this.closest('[id]')?.id,delay:animation.effect.getTiming().delay});
      return animation;
    };
  });
  await page.goto(process.argv[2]+'#home');
  await click('#ihStart');await click('[data-ih-preset="512x384"] >> nth=0');await click('#ihNewCreate');
  await page.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  const idle=()=>page.waitForFunction(()=>!document.getAnimations().some(a=>/illustro-(group|sequence|panel|sheet|choice)$/.test(a.id)));
  const waitFor=async name=>page.waitForFunction(name=>window.seen.some(row=>row.name===name),name,{timeout:2400});
  const reset=()=>page.evaluate(()=>window.seen=[]);
  const read=()=>page.evaluate(()=>window.seen);
  const tap=s=>page.locator(s).first().tap();
  const route=async(s,key)=>{
    await reset();await tap(s);
    try{await waitFor(key);}catch(e){console.log(s,key,await read());throw e;}
    console.log(s,key);
  };
  const select=async id=>page.evaluate(id=>document.getElementById(id).click(),id);
  await idle();
  await reset();await select('c04FocusToggle');await waitFor('arrival');
  await reset();await page.keyboard.press('Escape');await waitFor('focus-return');
  await route('#commandSearchOpen','search-open');
  const field=page.locator('#commandSearchDialog input[type=search]');
  await field.fill('ブラシ');
  await waitFor('reflow');
  await field.press('ArrowDown');
  assert(await page.evaluate(()=>document.activeElement.matches('.c04-command-run')));
  await page.keyboard.press('Escape');
  await route('#allFeatures','sequence');await idle();
  const menu=await page.evaluate(()=>{
    const panel=document.querySelector('#allFeaturesPanel');
    const initial=panel.getBoundingClientRect();
    document.querySelector('#featuresCategories button[data-category]:not([hidden])').click();
    const frame=()=>document.getAnimations().find(a=>a.id==='illustro-menu-frame');
    const move=frame();
    move.pause();move.currentTime=54;
    const middle=move.effect.target.getBoundingClientRect().height;
    const target=panel.getBoundingClientRect().height;
    document.querySelector('#featuresBack').click();
    const reverse=frame().effect.target.getBoundingClientRect().height;
    return {height:initial.height,bottom:initial.bottom,middle,target,reverse};
  });
  console.log('Menu resize',menu);
  assert(menu.bottom<=800&&menu.height>menu.middle&&menu.middle>menu.target&&Math.abs(menu.middle-menu.reverse)<.1);
  await tap('#featuresClose');
  await route('#studioPanels','sequence');
  await page.keyboard.press('Escape');
  await select('workspaceAssets');await idle();
  const add='#assetsBoxBody .asset-add';
  await route(add,'asset-toggle');
  assert(await page.locator('.asset-add-choices').isVisible());
  await tap(add);
  await page.setViewportSize({width:1024,height:768});
  for(const panel of ['workspaceReference','workspaceHistory','workspaceAutomation','workspaceLayout','workspaceNavigator','workspaceInspector','colorPage']){
    await reset();await select(panel);
    await page.waitForFunction(()=>document.querySelector('#rightDock').classList.contains('open'));
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await waitFor('sequence');
    console.log(panel,(await read()).filter(a=>a.name==='sequence').length);
    await idle();
    if(panel==='workspaceAutomation'){
      await tap('.c04-simple-macros summary:text-is("記録・編集")');
      await idle();
      await route('.c04-macro-add button:text-is("操作を追加")','reflow');
      await route('.c04-macro-add button:text-is("操作を追加")','reflow');
      assert.equal(await page.locator('.c04-macro-steps > *').count(),2);
    }
  }
  await tap('#colorShowPalette');await idle();
  const chips=page.locator('#colorPaletteList .color-swatch'),count=await chips.count();
  await route('[data-color-action=add-current]','reflow');
  assert.equal(await chips.count(),count+1);
  await tap('#colorShowColor');await idle();
  await tap('#colorAdvanced');
  await idle();
  const result=await page.evaluate(()=>{
    const pane=document.querySelector('.workspace-details-pane:not([hidden])');
    const back=pane.querySelector('.workspace-detail-back');
    const find=()=>pane.getAnimations().find(a=>a.id==='illustro-panel');
    const scale=()=>new DOMMatrixReadOnly(getComputedStyle(pane).transform).a;
    back.click();
    const exit=find();exit.pause();exit.currentTime=72;
    const mid=scale(),origin=getComputedStyle(pane).transformOrigin;
    document.querySelector('#colorAdvanced').click();
    const start=scale();
    return {mid,origin,start,open:!pane.inert&&!pane.hidden};
  });
  console.log('detail reversal',result);
  assert(result.open&&result.mid<1&&result.mid>.94&&Math.abs(result.start-result.mid)<.002);
  await idle();await route('.workspace-detail-back:visible','arrival');await idle();
  await tap('#paint');
  const ink=await page.locator('#canvas').getAttribute('data-revision-id');
  const c=await page.locator('#canvas').boundingBox();
  await page.mouse.move(c.x+c.width*.42,c.y+c.height*.42);
  await page.mouse.down();await page.mouse.move(c.x+c.width*.54,c.y+c.height*.54,{steps:8});await page.mouse.up();
  await page.waitForFunction(ink=>document.querySelector('#canvas').dataset.revisionId!==ink,ink);
  await tap('#smartFill');
  await route('#fillChoices [data-command=loop]','choice');
  await route('#shapes','sequence');await idle();
  await route('#studioContext [data-command=text]','sequence');await idle();
  await route('#studioContext [data-command=shapes]','sequence');await idle();
  await route('.shape-choices button:nth-child(3)','shape-outline');
  await route('#rulers','arrival');
  await page.waitForSelector('#draftChoice button:text-is("先に適用か破棄を選択")');
  await tap('#draftChoice button:text-is("破棄")');
  await route('#rulers','sequence');
  await tap('[data-ruler-preset=grid]');
  await page.waitForSelector('[data-ruler-preset=grid][aria-pressed=true]');
  await route('[data-ruler-preset=ellipse]','arrival');
  await tap('#studioEffects');
  await route('.effect-sections button:last-child','arrival');
  await tap('#selection');
  await route('[data-quick-shape=ellipse]','choice');
  await tap('#quickSelectAll');
  await tap('#studioSelection [data-command=transform]');
  await route('[data-transform-mode=trapezoid]','transform-shape');
  await page.waitForSelector('[data-transform-mode=trapezoid][aria-pressed=true]');
  const [start,mid,end]=await page.evaluate(()=>window.outline);
  console.log('Transform outline',{start,mid,end});
  assert(mid>start+.01&&mid<end-.01);
  await page.setViewportSize({width:390,height:800});
  await select('layersPage');await idle();
  const box=await page.locator('#sheetGrip').boundingBox();
  const x=box.x+box.width/2,y=box.y+20;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x,y-78,{steps:6});await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('#rightDock').classList.contains('tallSheet'));
  await idle();
  const tall=await page.locator('#sheetGrip').boundingBox();
  await page.mouse.move(x,tall.y+20);await page.mouse.down();await page.mouse.move(x,tall.y-22,{steps:4});
  await page.waitForFunction(()=>document.querySelector('#sheetGrip').style.translate!=='');
  const pull=await page.locator('#sheetGrip').boundingBox();
  assert(pull.y<tall.y&&pull.y>tall.y-10);
  await page.mouse.up();await idle();
  await page.evaluate(()=>document.documentElement.setAttribute('data-illustro-reduced-motion',''));
  await reset();await tap('#sheetGrip');await select('workspaceAssets');await tap(add);
  assert(!(await read()).some(a=>['choice','sequence','asset-toggle','sheet','reflow'].includes(a.name)));
  assert.deepEqual(errors,[]);
  console.log('Studio flows and gesture release verified');
}finally{await browser.close()}
