// Fresh Chromium profile only. Pass a production build URL.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--disable-gpu','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1080,height:720},locale:'ja-JP',
    hasTouch:true,colorScheme:'light',reducedMotion:'reduce'});
  page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const $=s=>page.locator(s),tap=s=>$(s).tap();
  const radio=id=>$('#uiAccent input[value="'+id+'"]');
  const select=async id=>{
    await radio(id).tap();
    assert.equal(await $('html').getAttribute('data-ui-accent'),id);
    assert.equal(await $('#uiAccent input:checked').inputValue(),id);
  };
  const mark=()=>$('#ihNavSettings').evaluate(e=>getComputedStyle(e,'::after').backgroundImage);
  const settings=new URL(process.argv[2]);settings.hash='settings';
  await page.goto(settings.href);
  await radio('rose').waitFor();
  assert(await radio('rose').isChecked());
  assert.equal(await $('#uiAccent').getByRole('radio').count(),8);
  assert.deepEqual(await $('#uiAccent input[type=radio]').evaluateAll(items=>items.map(item=>item.value)),
    ['rose','amber','blue','green','violet','mono','aurora','custom']);
  await select('amber');
  const amber=await mark();
  await radio('amber').press('ArrowRight');
  assert(await radio('blue').isChecked());
  assert.notEqual(await mark(),amber);
  const marks=new Set([amber,await mark()]);
  for(const id of ['green','violet','rose','mono','aurora']){
    await select(id);marks.add(await mark());
  }
  assert.equal(marks.size,7);
  assert.match(await mark(),/94, 168, 255.*198, 129, 222/);
  await select('custom');
  const code=$('#uiAccent input[type=text]');
  await code.fill('#ffffff');
  const light=await mark();
  await page.emulateMedia({colorScheme:'dark'});
  assert.notEqual(await mark(),light);
  assert.equal((await code.inputValue()).toUpperCase(),'#FFFFFF');
  await code.fill('#03BC71');
  const chosen=await mark();
  await code.fill('#12XY');
  assert.equal(await mark(),chosen);
  assert(await $('#accentError').isVisible());
  await code.press('Escape');assert.equal(await code.inputValue(),'#03BC71');
  await select('mono');await page.reload();await radio('mono').waitFor();
  assert(await radio('mono').isChecked());
  await select('custom');assert.equal(await code.inputValue(),'#03BC71');
  const hue=$('#uiAccent input[type=range]').first();
  await hue.press('Home');
  const custom=await code.inputValue();assert.notEqual(custom,'#03BC71');
  await page.reload();await code.waitFor();assert.equal(await code.inputValue(),custom);
  for(const width of [320,390,680,1024]){
    await page.setViewportSize({width,height:740});
    assert(await $('#uiAccent').evaluate(e=>e.scrollWidth<=e.clientWidth));
  }
  await tap('#ihNavHome');await tap('#ihStart');await tap('#ihNewCreate');
  await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#app').dataset.preparing&&!document.querySelector('#save').disabled);
  const revision=()=>$('#canvas').getAttribute('data-revision-id');
  const first=await revision(),r=await $('#canvas').boundingBox();
  await page.mouse.move(r.x+r.width/2-50,r.y+r.height/2);await page.mouse.down();
  await page.mouse.move(r.x+r.width/2+40,r.y+r.height/2+25,{steps:8});await page.mouse.up();
  await page.waitForFunction(id=>document.querySelector('#canvas').dataset.revisionId!==id,first);
  await tap('#studioSettings');await code.waitFor();
  const snapshot=async()=>[await revision(),await $('#studioColor').getAttribute('aria-label'),
    await $('#canvas').screenshot()];
  const before=await snapshot();
  const rail=()=>$('#toolShelf .tool-button[aria-pressed=true]').first().evaluate(e=>getComputedStyle(e,'::after').backgroundImage);
  const prior=await rail();
  await select('aurora');assert.notEqual(await rail(),prior);
  assert.match(await rail(),/94, 168, 255.*198, 129, 222/);
  await tap('#uiAccent header button');assert(await radio('rose').isChecked());
  const after=await snapshot();
  assert.equal(before[0],after[0]);assert.equal(before[1],after[1]);assert(before[2].equals(after[2]));
  await page.setViewportSize({width:390,height:800});
  await $('#handBar #handTools').waitFor();
  if(!await radio('custom').isVisible())await tap('#studioSettings');
  await select('custom');
  const last=$('#uiAccent input[type=range]').last();
  await page.waitForFunction(e=>{
    const r=e.getBoundingClientRect();
    return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===e;
  },await last.elementHandle());
  await last.press('End');await select('blue');
  await tap('#home');await tap('#ihNavSettings');
  assert.equal(await $('#uiAccent').count(),1);assert(await radio('blue').isChecked());
  assert.deepEqual(errors,[]);
  console.log('Accent choices, keyboard, light/dark, custom restoration, studio, painted canvas and phone checks passed.');
}finally{await browser.close();}
