// node scripts/adaptive-workspace/gesture-integrity.mjs <adaptive build URL>
// Use real event routing in fresh contexts, including the click after release.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const errors=[];
async function check(name,run){
  const p=await browser.newPage({viewport:{width:1280,height:820},hasTouch:true,locale:'ja-JP',reducedMotion:'reduce'});
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(20000);
  const cdp=await p.context().newCDPSession(p);
  const touch=(phase,...points)=>cdp.send('Input.dispatchTouchEvent',{
    type:'touch'+phase,touchPoints:points.map(([x,y],id)=>({x,y,id}))
  });
  const frame=()=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  const at=s=>p.locator(s).first(),click=s=>at(s).click();
  const point=async(s,x=.5,y=.5)=>{
    await at(s).scrollIntoViewIfNeeded();
    const r=await at(s).boundingBox();
    return [r.x+x*r.width,r.y+y*r.height];
  };
  async function interrupt(a,b,inspect){
    await touch('Start',a);await touch('Move',b);await frame();
    await inspect(); // Confirm the adjustment really began before cancelling.
    await touch('Cancel');await frame();
  }
  async function drag(a,...rest){
    await p.mouse.move(...a);await p.mouse.down();
    for(const pt of rest)await p.mouse.move(...pt);
    await p.mouse.up();await frame();
  }
  try{
    await p.goto(process.argv[2]+'#home');
    for(const s of ['#ihStart','[data-ih-preset="512x384"]','#ihNewCreate'])await click(s);
    await p.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
    await frame();
    await run({p,at,click,point,drag,touch,frame,interrupt});
    assert.deepEqual(errors,[]);
    console.log(name,'OK');
  }finally{await p.context().close();}
}
try{
  await check('Color editing, fast swipes, returning drags and palette order',async({p,at,click,point,drag,touch,frame,interrupt})=>{
    const paint=()=>at('#studioColor').getAttribute('aria-label'),initial=await paint();
    await click('#studioColor');
    const hue='#quickColor input[type=range]';
    await interrupt(await point(hue,.45),await point(hue,.7),async()=>assert.notEqual(await paint(),initial));
    assert.equal(await paint(),initial);
    await click('#quickColorPanel');
    const code=at('#colorHex'),set=async value=>{await code.fill(value);await code.press('Enter');await code.blur();};
    const save='.save-current-color:visible';
    await set('#ff0000');await p.mouse.click(...await point('#colorSlider0',.025));
    assert.equal(await at('#colorSlider0').inputValue(),'0');
    await click(save);assert(await at(save).isDisabled());
    await set('#00ff00');
    const n=await point('#colorNumber0'),left=[n[0]-72,n[1]];
    await drag(n,left,n);await click(save);
    await interrupt(n,left,async()=>assert.notEqual(await code.inputValue(),'#00FF00'));
    await set('#0000ff');
    for(const s of ['#colorNumber0','#colorSlider0'])assert.equal(await at(s).inputValue(),'240');
    await click(save);
    const tab=await point('#colorModelHSV');
    await drag(tab,[tab[0]-120,tab[1]]);
    assert.equal(await at('#colorModelRGB').getAttribute('aria-selected'),'true');
    await click('#colorModelHSL');await set('#ff0000');
    const mid=await point('#colorSlider2');
    for(const end of [.01,.99]){
      await p.mouse.move(...mid);await p.mouse.down();await p.mouse.move(...await point('#colorSlider2',end));
      assert.equal(await code.inputValue(),end<.5?'#000000':'#FFFFFF');
      await p.mouse.move(...mid);await p.mouse.up();
      assert.equal(await code.inputValue(),'#FF0000');
    }
    const r=await at('#colorOrbitWheel').boundingBox();
    const path=Array.from({length:13},(_,i)=>{
      const theta=(90+70*i/12)*Math.PI/180;
      return [r.x+(160+121.5*Math.cos(theta))*r.width/320,r.y+(73+41*Math.sin(theta))*r.height/160];
    });
    await touch('Start',path[0]);
    for(const pt of path.slice(1)){await touch('Move',pt);await frame();}
    assert.notEqual(await code.inputValue(),'#FF0000');
    for(const pt of path.slice(0,-1).reverse()){await touch('Move',pt);await frame();}
    await touch('End');assert.equal(await code.inputValue(),'#FF0000');
    await set('#112233');await click('#colorShowPalette');
    const chips=()=>p.locator('#colorPaletteList [data-palette-index]').evaluateAll(list=>list.map(e=>e.dataset.hex));
    const order=await chips(),before=await paint();
    assert.equal(order.length,3);
    const a=await point('[data-palette-index="0"]'),b=await point('[data-palette-index="2"]');
    await drag(a,b,a);assert.deepEqual(await chips(),order);
    await drag(a,[a[0]-80,a[1]]);assert.equal(await paint(),before);
    await drag(a,b);assert.deepEqual(await chips(),[order[1],order[2],order[0]]);
    await click('[data-palette-index="0"]');assert((await paint()).includes(order[1]));
  });
  await check('Pressure curve and phone sheet',async({p,at,point,click,drag,frame,interrupt})=>{
    await click('#studioBrush');await click('#quickBrushSettings');
    for(const text of ['筆圧と入り抜き','筆圧を細かく調整'])await click('#brushBoxDetails summary:text-is("'+text+'")');
    const chart='#brushCurveChart';
    const points=()=>at(chart).locator('circle').evaluateAll(cs=>cs.map(c=>[c.getAttribute('cx'),c.getAttribute('cy')]));
    const before=await points();
    await interrupt(await point(chart,.4,.16),await point(chart,.55,.35),async()=>assert.notDeepEqual(await points(),before));
    assert.deepEqual(await points(),before);
    await click('#brushBoxDetails .workspace-detail-back');
    await p.setViewportSize({width:390,height:844});await frame();
    if(!await at('#sheetGrip').isVisible())await click('#studioLayerTarget');
    const grip=await point('#sheetGrip'),expanded=()=>at('#sheetGrip').getAttribute('aria-expanded');
    const start=await expanded();
    await drag(grip,[grip[0],grip[1]+(start==='true'?100:-100)],grip);
    assert.equal(await expanded(),start);
    await click('#sheetGrip');assert.notEqual(await expanded(),start);
  });
  await check('Single stroke, curve ownership and gradient stops',async({p,at,click,point,touch,interrupt,frame})=>{
    const canvas=at('#canvas'),head=()=>canvas.getAttribute('data-revision-id'),start=await head();
    await p.mouse.move(...await point('#canvas',.35,.47));await p.mouse.down();
    await p.mouse.move(...await point('#canvas',.62,.53),{steps:10});await p.mouse.up();
    await p.waitForFunction(id=>document.querySelector('#canvas').dataset.revisionId!==id,start);
    const drawn=await head();
    await click('#studioStroke');await click('#strokePage [data-edit=color]');
    const plane='.stroke-sv-plane',a=await point(plane,.8,.32),t=await point(plane,.7,.65);
    const ink=()=>at('[data-stroke-hex]').inputValue(),before=await ink();
    await interrupt(a,t,async()=>assert.notEqual(await ink(),before));
    assert.equal(await ink(),before);
    await touch('Start',a);await touch('Move',await point(plane,.7,1.06));await touch('End');
    assert.equal(await ink(),'#000000');
    assert(Math.abs(await at(plane+' span').evaluate(el=>parseFloat(el.style.left))-70)<1);
    await p.mouse.click(...a,{button:'right'});assert.equal(await ink(),'#000000');
    await click('#strokePage [data-edit=close]');await click('#studioEffects');
    await click('.raster-effects [data-kind=curves]');
    const q='canvas[aria-label^="トーンカーブ"]:visible';
    const points=()=>at(q).evaluate(el=>[...el.parentElement.querySelectorAll('option')].map(o=>o.textContent).filter(s=>s.includes('→')));
    const original=await points();
    const first=await point(q,.44,.32),second=await point(q,.78,.3);
    await interrupt(await point(q,.38,.65),first,async()=>assert.notDeepEqual(await points(),original));
    assert.deepEqual(await points(),original);
    await touch('Start',first);const one=await points();
    assert.equal(one.length,original.length+1);
    await touch('Start',first,second);assert.deepEqual(await points(),one);
    await touch('Move',[first[0],first[1]+45],second);await touch('End');
    const moved=await points();
    assert.notDeepEqual(moved,one);
    assert.deepEqual(moved.filter(s=>original.includes(s)),original);
    await click('#draftChoice button:text-is("破棄")');
    await click('[data-command=gradientMap]');
    const track='.gradient-map-track';
    if(!await at(track).isVisible())await click('[data-edit-panel=gradient-map] button:visible');
    const stops=()=>at(track).locator('[data-stop]').evaluateAll(pins=>pins.map(el=>el.ariaLabel));
    const old=await stops();
    await interrupt(await point(track,.37),await point(track,.7),async()=>assert.equal((await stops()).length,old.length+1));
    assert.deepEqual(await stops(),old);
    await p.mouse.click(...await point(track,.4));await frame();
    assert.equal((await stops()).length,old.length+1);
    assert.equal(await head(),drawn);
  });
}finally{await browser.close();}
