// Run on a clean production preview profile, using a disposable work only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const p=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true,locale:'ja-JP'});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(12000);
  const $=selector=>p.locator(selector).first();
  const click=s=>$(s).click();
  const preview=$('.illustro-artwork-preview'),hold=$('.fx-editor .fx-hold'),resume=$('.raster-effects .fx-revisit');
  const head=()=>$('#canvas').getAttribute('data-revision-id');
  const pixels=()=>preview.evaluate(el=>el.toDataURL());
  const ready=()=>p.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  const changed=old=>p.waitForFunction(id=>document.querySelector('#canvas').dataset.revisionId!==id,old);
  const resize=async phone=>{
    await p.setViewportSize(phone?{width:390,height:844}:{width:1280,height:800});
    await p.waitForFunction(compact=>document.body.classList.contains('workspace-sheet')===compact,phone);
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  const rotateWhileEditing=async target=>{
    await target.focus();
    for(const phone of [true,false]){
      await resize(phone);
      assert(await target.evaluate(el=>el.checkVisibility()&&el===document.activeElement&&!el.closest('[inert]')),
        'Visible effect editor lost during resize');
    }
  };
  const line=async offset=>{
    const r=await $('#canvas').boundingBox(),prior=await head();
    await p.mouse.move(r.x+r.width*.34,r.y+r.height*.5+offset);
    await p.mouse.down();await p.mouse.move(r.x+r.width*.63,r.y+r.height*.46+offset,{steps:12});await p.mouse.up();
    await changed(prior);
  };
  const down=async()=>{
    await hold.scrollIntoViewIfNeeded();
    const r=await hold.boundingBox();
    await p.mouse.move(r.x+r.width/2,r.y+r.height/2);
    await p.mouse.down();
    assert.equal(await hold.getAttribute('aria-pressed'),'true');
  };
  const radius=$('.fx-editor .workspace-details-body input[type=number]');
  const tune=async value=>{
    await radius.evaluate(async(input,n)=>{
      input.value=String(n);input.dispatchEvent(new Event('input',{bubbles:true}));
      await new Promise(requestAnimationFrame);
    },value);
    await p.waitForFunction(()=>document.querySelector('.raster-effects').ariaBusy!=='true'&&
      !!document.querySelector('.illustro-artwork-preview'));
  };
  const apply=async old=>{
    await click('#draftChoice button:text-is("適用")');await changed(old);await resume.waitFor();
  };
  await p.goto(process.argv[2]+'#home');
  await click('#ihStart');await click('[data-ih-preset="512x384"]');await click('#ihNewCreate');
  await ready();await click('#paint');await line(0);const ink=await head();
  await click('#studioEffects');await click('.effect-library [data-kind=gaussian]');await hold.waitFor();
  await preview.waitFor();
  // Disable transparency lock, so a dark, single-colour stroke also changes.
  const alpha=$('.fx-editor label:has-text("元の透明度を保つ") input[type=checkbox]');
  if(await alpha.isChecked()){
    await click('.fx-editor .fx-fine summary');await alpha.click();
  }
  await tune(9);
  const blurred=await pixels();
  await rotateWhileEditing(hold);assert((await pixels())===blurred);
  await down();await preview.waitFor({state:'detached'});await p.mouse.up();
  assert((await pixels())===blurred);
  await down();await hold.dispatchEvent('pointercancel',{pointerId:1});await preview.waitFor();await p.mouse.up();
  assert((await pixels())===blurred);
  await down();await p.evaluate(()=>window.dispatchEvent(new Event('blur')));await p.mouse.up();
  assert((await pixels())===blurred);
  await hold.focus();await p.keyboard.down('Space');await preview.waitFor({state:'detached'});await p.keyboard.up('Space');
  assert((await pixels())===blurred);
  assert.equal(await head(),ink);
  await apply(ink);const filtered=await head();
  console.log('Original on hold, release, blur, keyboard and explicit commit OK');
  await resume.tap();await hold.waitFor();
  assert.equal(await radius.inputValue(),'9');
  assert(!(await $('#draftChoice').isVisible()));
  await down();const original=await pixels();assert(original!==blurred);
  await p.mouse.up();await preview.waitFor({state:'detached'});
  // Closing an untouched saved effect must also drop its editing steps.
  await $('.raster-effects').evaluate(el=>{el.open=false;});
  await hold.waitFor({state:'hidden'});
  await $('.raster-effects').evaluate(el=>{el.open=true;});
  await resume.click();await hold.waitFor();assert.equal(await radius.inputValue(),'9');
  await tune(3);assert((await pixels())!==blurred);
  await down();assert((await pixels())===original);await p.mouse.up();
  await tune(9);assert((await pixels())===blurred,'re-edit applied the effect twice');
  await click('#draftChoice button:text-is("破棄")');
  await resume.waitFor();assert.equal(await head(),filtered);
  await resume.click();await tune(3);await apply(filtered);
  const edited=await head();await click('#undo');await changed(edited);
  assert.equal(await head(),filtered);
  await click('#paint');await line(42);const later=await head();
  await click('#studioEffects');await $('.raster-effects .effect-library').waitFor();
  assert(!await resume.isVisible());assert.equal(await head(),later);
  console.log('Saved blur re-edit, original pixels, discard, undo and later-stroke protection OK');
  await click('[data-command=colorAdjustment]');await click('.adjustment-samples [data-kind=brightness]');
  const tone=$('.adjustment-controls > .c06-clipboard-grid input[type=number]');
  await tone.evaluate(field=>{field.value='56';field.dispatchEvent(new Event('input',{bubbles:true}));});
  await $('.adjustment-controls .assist-previews').waitFor();
  const adjusted=await pixels();
  const press=$('.adjustment-controls .fx-hold');
  await rotateWhileEditing(press);assert((await pixels())===adjusted);
  await press.focus();await p.keyboard.down('Space');
  assert((await pixels())!==adjusted);
  await p.keyboard.up('Space');assert((await pixels())===adjusted);
  await click('#draftChoice button:text-is("破棄")');
  await preview.waitFor({state:'detached'});assert.equal(await head(),later);
  await resize(true);
  assert(await $('#rightDock').evaluate(el=>el.inert&&el.classList.contains('dock-collapsed')),
    'Idle gallery should follow the regular compact layout');
  await resize(false);
  assert(await $('#rightDock').evaluate(el=>!el.inert&&el.classList.contains('open')));
  assert.deepEqual(errors,[]);
  console.log('Adjustment layer comparison and discard OK');
}finally{await browser.close();}
