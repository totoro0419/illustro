import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const {PNG}=require(process.env.PREP_PNG_PATH??'pngjs');
const base=(process.env.R2_AUDIT_FIX_URL??'https://totoro0419.github.io/illustro/r2-audit-fixes-round4/').replace(/\/$/,'')+'/';
const id=process.argv[2],expected=process.env.EXPECTED_COMMIT_SHA;
const stage6=process.env.ILLUSTRO_STAGE6==='1';
const namespace=stage6?'illustro-action-workspace-editor':'illustro-r2-audit-fixes-round4';
const browser=await chromium.launch({headless:true,...(process.env.R2_CHROME_CHANNEL?{channel:process.env.R2_CHROME_CHANNEL}:{}),args:['--no-sandbox','--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
let context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,acceptDownloads:true});
let page=await context.newPage(),canvas=page.locator('#canvas');
const dir=await mkdtemp(join(tmpdir(),'illustro-r4-'));
const b=(name,root=page)=>root.getByRole('button',{name,exact:true});
const wait=async f=>page.waitForFunction(f,undefined,{timeout:60000});
const idle=()=>wait(()=>document.querySelector('#canvas')?.dataset.historyBusy==='false'&&!document.querySelector('#brush')?.disabled);
const doc=()=>canvas.getAttribute('data-document-id');
const rev=()=>canvas.getAttribute('data-revision-id');
const change=async before=>{await page.waitForFunction(old=>document.querySelector('#canvas')?.dataset.revisionId!==old,before,{timeout:60000});await idle();};
async function choose(select,value){
  if(await select.inputValue()===value)return;
  const label=await select.locator('option[value="'+value+'"]').textContent();
  if(await select.isVisible()){await select.selectOption(value);return;}
  const trigger=select.locator('xpath=following-sibling::button[contains(@class,"workspace-choice")][1]');
  await trigger.click();const list=page.locator('#'+await trigger.getAttribute('aria-controls'));
  await list.getByRole('option',{name:label,exact:true}).click();
  assert.equal(await select.inputValue(),value);
}
async function create(name){
  const old=await doc();
  await page.locator('#ihStart').click();
  await page.locator('#ihNewName').evaluate((input,n)=>{input.value=n;input.dispatchEvent(new Event('input',{bubbles:true}));},name);
  const setup=page.locator('#ihCanvasSetup');
  if(!await setup.evaluate(e=>e.open))await setup.locator(':scope > summary').click();
  await page.locator('#ihNewWidth').fill('512');await page.locator('#ihNewHeight').fill('384');
  if(stage6)await choose(page.locator('#ihNewBackground'),'transparent');else await page.locator('#ihNewBackground').selectOption('transparent',{force:true});
  await page.locator('#ihNewCreate').click();await canvas.waitFor({state:'visible'});await page.waitForFunction(old=>{const id=document.querySelector('#canvas')?.dataset.documentId;return !!id&&id!==old;},old,{timeout:60000});await idle();
  await wait(()=>!document.querySelector('#new')?.disabled&&document.querySelector('#status')?.textContent?.includes('描画できます'));
}
async function openBox(box){
  const body=page.locator('#'+box+'Body'),toggle=page.locator('[aria-controls="'+box+'Body"].box-toggle');
  if(!await body.isVisible()){
    if(!await toggle.isVisible())await page.locator('#workspacePanel').click();
    if(!await toggle.isVisible()){
      await page.locator('#allFeatures').click();await page.locator('#workspaceToggle').click();
    }
    await toggle.waitFor({state:'visible'});await toggle.click();
  }
  await body.waitFor({state:'visible'});return body;
}
async function coords(x,y){
  const box=await page.locator('.surface').boundingBox(),v=JSON.parse(await canvas.getAttribute('data-view'));assert.ok(box&&v.zoom>0);assert.equal(v.rotation,0);
  return [box.x+v.cssWidth/2+v.panX+(x-v.documentWidth/2)*v.zoom,box.y+v.cssHeight/2+v.panY+(y-v.documentHeight/2)*v.zoom];
}
async function verifyRelease(){
  const r=await page.request.get(base+'release.json');assert.ok(r.ok());const release=await r.json();
  assert.equal(release.sourceCommit,expected);if(stage6)assert.equal(release.storageNamespace,namespace);else assert.equal(release.isolatedStorage,true);
}

async function home(){await page.goto(base+'?backend=webgl2&r4='+id+'#home',{waitUntil:'domcontentloaded',timeout:60000});await page.locator('#ihStart').waitFor({timeout:60000});}
async function saveCopy(name){
  await idle();
  await page.evaluate(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true}));
  const dl=page.waitForEvent('download',{timeout:60000});
  await page.locator('#saveCopy').evaluate(e=>e.click());
  const file=join(dir,name+'.illustro');await (await dl).saveAs(file);return file;
}
async function sections(file){
  const data=await readFile(file),n=data.readUInt32LE(16),manifest=JSON.parse(data.subarray(24,24+n).toString());
  return new Map(manifest.sections.map(s=>[s.id,{...s,bytes:data.subarray(24+n+s.offset,24+n+s.offset+s.length)}]));
}
async function mask(name,expectedMask){
  // Read the persisted real per-pixel selection after the UI's debounced store,
  // without repeatedly serializing the whole artwork for every combination.
  const expected=expectedMask.toString('base64');
  await page.waitForFunction(async expected=>{
    const doc=document.querySelector('#canvas')?.dataset.documentId;
    const db=await new Promise((resolve,reject)=>{const q=indexedDB.open((document.body.classList.contains('studio')?'illustro-action-workspace-editor':'illustro-r2-audit-fixes-round4')+'-c06-selections-v1',1);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
    try{
      const entry=await new Promise((resolve,reject)=>{const q=db.transaction('selections','readonly').objectStore('selections').get('current:'+doc);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
      const bytes=entry?new Uint8Array(await entry.alpha.arrayBuffer()):new Uint8Array(512*384);
      if(bytes.length!==512*384)return false;
      let str='';for(let i=0;i<bytes.length;i+=8192)str+=String.fromCharCode(...bytes.subarray(i,i+8192));
      return btoa(str)===expected;
    }finally{db.close();}
  },expected,{timeout:10000,polling:100});
  console.log('PASS full persisted selection pixels '+name);
}
async function nativeMask(name){
  const view=JSON.parse(await canvas.getAttribute('data-view')),area=view.documentWidth*view.documentHeight;
  const s=await sections(await saveCopy(name)),a=s.get('c06.selection.active');
  if(!a)return Buffer.alloc(area);
  if(a.type!=='selection.alpha.rle.v2'){assert.equal(a.bytes.length,area);return a.bytes;}
  const out=[];for(let i=0;i<a.bytes.length;){const c=a.bytes[i++];if(c<128){for(let j=0;j<=c;j++)out.push(a.bytes[i++]);}else{const x=a.bytes[i++];for(let j=0;j<c-127;j++)out.push(x);}}
  assert.equal(out.length,area);return Buffer.from(out);
}
async function openPanel(id){if(stage6){await page.locator('[data-action-id="'+id+'"]').click();await page.locator('#studioContext').locator('..').getByRole('button',{name:'調整',exact:true}).click();}else await page.locator('#'+id).click();const p=page.locator('[data-tool-panel="'+id+'"]');if(!await p.evaluate(e=>e.open))await p.locator('summary').first().click();return p;}
async function numeric(p,rect){
  await b('座標と大きさで四角く選ぶ',p).click();
  const d=page.locator('dialog.illustro-app-dialog[open]');await d.locator('input').fill(rect.join(', '));await b('確定',d).click();await d.waitFor({state:'hidden'});
  await page.waitForFunction(()=>/選択範囲を更新しました|選択を解除しました/.test(document.querySelector('.c06-selection-panel output')?.textContent??''));await idle();
}
function expectedMask(a,b,mode){const result=Buffer.alloc(512*384);for(let y=0;y<384;y++)for(let x=0;x<512;x++){const inside=r=>r&&x>=r[0]&&y>=r[1]&&x<r[0]+r[2]&&y<r[1]+r[3];const A=!!inside(a),B=!!inside(b);result[y*512+x]=255*Number(mode==='replace'?B:mode==='add'?A||B:mode==='subtract'?A&&!B:mode==='intersect'?A&&B:A!==B);}return result;}
async function draw(x1,y1,x2,y2){const old=await rev();await page.mouse.move(...await coords(x1,y1));await page.mouse.down();await page.mouse.move(...await coords(x2,y2),{steps:20});await page.mouse.up();await change(old);}
async function reopen(file,copy=false){
  const old=await doc();await page.locator('#openFile').setInputFiles(file);
  if(copy)await b('別作品として複製').click();
  await page.waitForFunction(old=>{const id=document.querySelector('#canvas')?.dataset.documentId;return !!id&&id!==old;},old,{timeout:60000});await idle();
}
async function fresh(){await context.close();context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,acceptDownloads:true});page=await context.newPage();canvas=page.locator('#canvas');await home();}
async function checkBrush(id,size){assert.equal(await page.locator('#brush').inputValue(),id);assert.equal(Number(await page.locator('#sizeNumber').inputValue()),size);}
async function brushState(file){const s=(await sections(file)).get('brush.editing-state');assert.ok(s,'brush state missing');return JSON.parse(s.bytes.toString());}
async function png(name){
  if(stage6)await page.locator('#studioExport').click();else{await page.locator('#fileActionsOpen').click();await page.locator('#exportImage').click();}
  const d=page.locator('#exportDialog');await d.waitFor();
  await choose(d.locator('#exportFormat'),'png');await choose(d.locator('#exportLayerScope'),'artwork');
  await d.locator('#exportPixelScale').fill('1');const dl=page.waitForEvent('download',{timeout:60000});
  await d.locator('#exportRun').click();const file=join(dir,name+'.png');await (await dl).saveAs(file);return PNG.sync.read(await readFile(file));
}
function coverage(im,x,y,w,h){let n=0;for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)if(im.data[(j*im.width+i)*4+3]>0)n++;return n;}
try{
  await verifyRelease();await home();
  if(id==='SEL-001'){
    await create('round4-selection');const p=await openPanel('selection');
    const mode=p.getByLabel('選択範囲を組み合わせる方法',{exact:true}),A=[180,120,80,70],B=[220,150,90,60];
    for(const m of ['replace','add','subtract','intersect','xor']){
      await choose(mode,'replace');await numeric(p,A);await choose(mode,m);await numeric(p,B);
      await mask('numeric-'+m,expectedMask(A,B,m));
    }
    await b('選択だけ元に戻す',p).click();await mask('undo',expectedMask(null,A,'replace'));
    await b('選択だけやり直す',p).click();await mask('redo',expectedMask(A,B,'xor'));
    await b('座標と大きさで四角く選ぶ',p).click();const d=page.locator('dialog.illustro-app-dialog[open]');await d.locator('input').fill('-1,0,5,5');await b('確定',d).click();assert.ok(await d.isVisible());await b('キャンセル',d).click();await mask('invalid',expectedMask(A,B,'xor'));assert.deepEqual(await nativeMask('selection-saved'),expectedMask(A,B,'xor'));
    console.log('PASS numeric 5 modes full mask, selection undo/redo, invalid/cancel and portable native mask');
  }else if(id==='BRU-011'){
    await create('round4-brush');
    await choose(page.locator('#brush'),'foundation-technical');await page.locator('#sizeNumber').fill('9');await page.locator('#sizeNumber').press('Enter');
    await checkBrush('foundation-technical',9);
    await draw(150,130,260,130);const file=await saveCopy('brush');const state=await brushState(file);assert.equal(state.preset.id,'foundation-technical');assert.equal(state.preset.size,9);
    await reopen(file,true);await checkBrush('foundation-technical',9);
    await fresh();await reopen(file);await checkBrush('foundation-technical',9);
    await draw(150,230,260,230);const restored=await brushState(await saveCopy('brush-restored'));assert.deepEqual(restored.preset,state.preset);
    console.log('PASS native brush section, duplicate, isolated context, subsequent stroke and resave');
  }else if(id==='LIN-006'||id==='LIN-FILL'){
    await create('round4-import-base');const old=await doc();
    await page.locator('#openFile').setInputFiles(process.env.R2_ROUND4_FIXTURE_DIR+'/line-art.png');
    const opened=page.waitForFunction(old=>{const id=document.querySelector('#canvas')?.dataset.documentId;return !!id&&id!==old;},old,{timeout:60000});
    const warning=b('編集用に開く');
    const choice=await Promise.race([opened.then(()=>false),warning.waitFor({state:'visible',timeout:60000}).then(()=>true)]);
    if(choice){await warning.click();await opened;}
    await idle();console.log('PASS original fixture opened');
    if(id==='LIN-FILL'){
      const panel=await openPanel('smartFill');
      const mode=panel.locator('select:has(option[value="lasso-closed"])');
      const ref=panel.locator('select:has(option[value="vector-visible"])');
      await choose(mode,'color');await choose(ref,'active');
      await b('領域を選択範囲にする',panel).click();
      await page.mouse.click(...await coords(20,20));
      await b('候補を適用',panel).click();
      assert.equal(await canvas.getAttribute('data-committed-strokes'),'0','selection must not draw a stroke');
      await wait(()=>[...document.querySelectorAll('[data-tool-panel="smartFill"] output')].some(e=>e.textContent.includes('領域を選択しました')));
      const selection=await nativeMask('closed-region');
      assert.equal(selection.length,128*96);
      assert.equal(selection[20*128+20],255);assert.equal(selection[2*128+2],0);assert.equal(selection[20*128+55],0);assert.equal(selection[8*128+20],0);
      console.log('PASS fixture closed-region selection interior, exterior, other region and ink pixels');
      await page.locator('[data-action-id="selection"]').click();
      await page.locator('#studioContext [data-command=clear]').click();
      const fill=await openPanel('smartFill');
      await choose(fill.locator('select:has(option[value="lasso-closed"])'),'color');
      await choose(fill.locator('select:has(option[value="vector-visible"])'),'active');
      await fill.getByLabel('通常塗りも候補を確認してから適用',{exact:true}).check();
      const before=await png('before-fill');
      // Reopen the actual production fill UI after export.
      await page.locator('[data-action-id="smartFill"]').click();
      await page.locator('#studioContext [data-command=single]').click();
      await page.mouse.click(...await coords(20,20));
      await page.locator('#studioContext [data-command=commitFill]').click();
      await wait(()=>[...document.querySelectorAll('[data-tool-panel="smartFill"] output')].some(e=>e.textContent.includes('塗りを反映しました')));
      await idle();
      const after=await png('after-fill');
      const pixel=(im,x,y)=>Array.from(im.data.subarray((y*im.width+x)*4,(y*im.width+x)*4+4));
      assert.equal(after.width,128);assert.equal(after.height,96);
      assert.equal(pixel(before,20,20)[3],0);assert.equal(pixel(after,20,20)[3],255);
      for(const [x,y] of [[2,2],[55,20],[20,8]])assert.deepEqual(pixel(after,x,y),pixel(before,x,y));
      console.log('PASS fixture single-region fill interior, exterior, adjacent region, original ink');
      await page.locator('#studioContext [data-command=shade]').click();
      await wait(()=>document.querySelector('#canvas').dataset.selectedLayerName==='影');
      assert.equal(await canvas.getAttribute('data-layer-count'),'2');
      assert.deepEqual(await nativeMask('shade'),selection);
      console.log('PASS shade layer inherits the exact saved closed-region mask');
    }else{
    const p=await openPanel('smartFill');const advanced=p.getByText('線画の解析・細かい調整',{exact:true});if(await advanced.isVisible()&&!await b('線画を解析・更新',p).isVisible())await advanced.click();
    const g=p.getByLabel('埋める隙間（px）',{exact:true});await g.fill('8');await g.press('Tab');await b('線画を解析・更新',p).click();
    await page.waitForFunction(()=>[...document.querySelectorAll('[data-tool-panel="smartFill"] output')].some(e=>/閉領域|確定待ち/.test(e.textContent??'')),undefined,{timeout:60000});
    for(const point of [[62,8],[100,8]]){
      await b('キャンバスで隙間を調べる',p).click();await page.mouse.click(...await coords(...point));
      await p.getByLabel('隙間候補の拡大表示',{exact:true}).waitFor({state:'visible',timeout:30000});
      await page.waitForFunction(()=>[...document.querySelectorAll('[data-tool-panel="smartFill"] output')].some(e=>/隙間候補 \d+\/\d+/.test(e.textContent??'')));
    }
    await b('この接続を取り消す',p).click();await b('線画領域を確定・保存',p).click();await idle();
    await saveCopy('line-region');
    console.log('PASS original fixture local candidate UI at both gaps, explicit rejection and save');
    }
  }else throw Error('unknown case '+id);
  const names=await page.evaluate(async()=> (await indexedDB.databases()).map(db=>db.name));
  assert.ok(names.length>0&&names.every(n=>n?.startsWith(namespace)),JSON.stringify(names));
  console.log('PASS '+id+' '+expected);
}catch(error){await page.screenshot({path:'r2-'+id+'-failure.png',fullPage:true}).catch(()=>{});console.error('FAIL',id,await page.evaluate(()=>({status:document.querySelector('#status')?.textContent,outputs:[...document.querySelectorAll('[data-tool-panel="smartFill"] output,.c06-selection-panel output')].map(e=>e.textContent),dialogs:[...document.querySelectorAll('dialog[open]')].map(e=>e.textContent),canvas:document.querySelector('#canvas')?.dataset})).catch(()=>null),error);throw error;}
finally{await browser.close();await rm(dir,{recursive:true,force:true});}
