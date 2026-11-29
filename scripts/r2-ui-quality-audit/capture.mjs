import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.RT_PLAYWRIGHT_PATH);
const base='http://127.0.0.1:4173/';
const out='docs/ui-audit/evidence/retry-'+process.env.GITHUB_RUN_ID;
await mkdir(out,{recursive:true});
const routes=[
['H01','1','ホーム',[],'home'],['H02','2','新規作品',[],'new'],
['E01','3','描画画面',[]],['E02','4','その他機能一覧',['#allFeatures']],
['B01','5','ブラシ一覧',['#brushPage']],['C01','6','色',['#colorPage']],
['L01','7','レイヤー',['#layer']],['L02','7','レイヤー操作',['#layer','#layerSettingsTrigger']],
['L03','7','マスク',['#layer','#layerSettingsTrigger','#layerVectorMask > summary']],['L04','7','表示案',['#layer','#layerSettingsTrigger','#layerComps > summary']],
['F01','8','塗りつぶし',['#smartFill']],['F02','8','線画詳細',['#smartFill','[data-tool-panel="smartFill"] summary:text-is("線画の解析・細かい調整")']],
['S01','9','選択',['#selection']],['T01','10','変形',['#transform']],['T02','10','移動',['#move']],
['R01','11','図形',['#shapes']],['R02','11','定規',['#rulers']],['X01','12','補正・効果',['#workspaceEffects']],['X02','12','混色・修復',['#smudge']],
['V01','13','ドット絵',[],'command','ドット絵','1pxのドットペン'],
['M01','14','素材庫',[],'command','素材庫','素材庫'],['M02','14','参考資料',[],'command','参考資料ボード','参考資料ボード'],
['Y01','15','履歴',['#workspaceHistory','#openArtworkHistory']],['A01','16','自動操作',[],'command','自動操作','操作セットを記録・再生'],
['D01','17','作品メニュー',['#fileActionsOpen']],['D02','17','作品情報',['#fileActionsOpen','#fileDocumentInfo']],
['G01','18','作業欄設定',[],'command','作業欄の設定','作業欄の設定'],
['Q01','19','機能検索',[],'search'],['Q02','19','表示メニュー',['#viewActionsOpen']],
['Z01','20','表示パネル',['#workspaceNavigator']],['Z02','20','右パネル折りたたみ',['#close']],
['E03','4','消しゴム',['#erase']],['C02','6','スポイト',['#eyedropper']],
['L05','7','合成モード',['#layer','#layerBlendMode']],
['X03','12','レイヤーフィルター',[],'command','レイヤーのフィルター','レイヤーのフィルターを開く'],
['B02','5','ブラシ詳細',['#brushPage','button:text-is("ブラシ設定")']],['Z07','20','集中表示',['#viewActionsOpen','#c04FocusToggle']],['D03','17','書き出し',['#fileActionsOpen','#exportImage']],['X05','12','画像から候補',[],'command','画像から候補を出す','画像から候補を出す'],['S03','9','コピー・貼り付け',[],'command','コピー・切り取り・貼り付け','コピー・切り取り・貼り付け'],['H04','2','新規作品詳細',['#ihCanvasSetup > summary'],'new'],['W01','3','描画・消しゴム・取り消し',[],'workflow'],
...['drawing','fill-color-region','selection-transform','vector-text-shape','guides-rulers','layers-compositing','adjust-filter-retouch','reference-assets','history-automation','canvas-view','document-output','workspace-settings'].map((x,i)=>['Q'+(10+i),'19','機能分類 '+x,['#allFeatures','[data-category="'+x+'"]']])
];
const sizes=process.env.UI_AUDIT_MODE==='pilot'?[[1440,900],[390,844]]:[[1440,900],[1280,800],[800,1280],[390,844]];
const prior=JSON.parse(await (await import('node:fs/promises')).readFile('docs/ui-audit/evidence/retry-46226009415/run-summary.json','utf8'));
const previousOk=new Set(prior.results.filter(x=>x.capture==='acquired').map(x=>x.key));
const pilotIds=new Set(['H01','H02','E01','E02','F02','L03','Q12','Q17','B02','Z07','W01']);
const results=[];
const browser=await chromium.launch({headless:true,channel:'chrome',args:['--no-sandbox','--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
async function check(size){
 const [width,height]=size;let context,page;let errors=[];
 async function fresh(){await page.goto(base+'?backend=webgl2',{waitUntil:'domcontentloaded',timeout:60000});await page.locator('#ihStart').waitFor({timeout:30000});}
 const rows=[];
 for(const [id,group,name,selectors,mode,query,label] of routes){
 const key=id+'-'+width+'x'+height;
 if(process.env.UI_AUDIT_MODE==='pilot'?!pilotIds.has(id):previousOk.has(key)&&!['H01','H02','E01'].includes(id))continue;let clicks=[],entry={id,group,name,width,height,key,code:'not-reviewed',visual:'not-reviewed',capture:'not-acquired',operation:'not-run',clicks};
 context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:width<1440,isMobile:false});page=await context.newPage();page.setDefaultTimeout(7000);errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 try{
 await fresh();
 const click=async sel=>{let l=page.locator(sel).filter({visible:true}).first(); if(!await l.count()){entry.unavailableSelector=sel;throw Error('No visible target: '+sel);}let box=await l.boundingBox(); entry.attempt={selector:sel,box,hit:await l.evaluate(e=>{let r=e.getBoundingClientRect(),t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return t?{id:t.id,cls:String(t.className),tag:t.tagName}:null})}; if(width===390)await l.tap();else await l.click();clicks.push({selector:sel,box});};
 if(mode!=='home'){await click('#ihStart');
 if(mode==='new'){for(const sel of selectors){const loc=page.locator(sel).first(); if(!await loc.evaluate(e=>e.parentElement.open))await click(sel);}}
 if(mode!=='new'){const setup=page.locator('#ihCanvasSetup');if(!await setup.evaluate(e=>e.open))await click('#ihCanvasSetup > summary');await page.locator('#ihNewWidth').fill('512');await page.locator('#ihNewHeight').fill('384');// default transparent background already selected; no hidden control interaction
 if(await page.locator('#ihNewBackground').inputValue()!=='transparent')throw Error('Unexpected fixture default');await click('#ihNewCreate');await page.waitForFunction(()=>!document.querySelector('#brush')?.disabled&&document.querySelector('#canvas')?.dataset.documentWidth==='512',undefined,{timeout:30000});
 if(mode==='search'||mode==='command'){await page.keyboard.press('Control+k');clicks.push({key:'Control+k'});await page.locator('#commandSearchDialog').waitFor({state:'visible'});if(mode==='command'){await page.locator('#commandSearchDialog input[type=search]').fill(query);let l=page.locator('#commandSearchDialog .c04-command-run').filter({hasText:label}).first();await l.click();clicks.push({command:label});}}
 for(const sel of selectors){await click(sel);if(/^#[A-Za-z][\w-]*$/.test(sel)){let tool=sel.slice(1);let p=page.locator('[data-tool-panel="'+tool+'"]:visible').first();if(await p.count()&&await p.evaluate(e=>e.tagName==='DETAILS'&&!e.open))await p.locator(':scope > summary').click();}}
 if(mode==='workflow'){const c=page.locator('#canvas');const b=await c.boundingBox();const n=Number(await c.getAttribute('data-committed-strokes'));await page.mouse.move(b.x+b.width*.4,b.y+b.height*.4);await page.mouse.down();await page.mouse.move(b.x+b.width*.6,b.y+b.height*.6,{steps:10});await page.mouse.up();await page.waitForFunction(n=>Number(document.querySelector('#canvas').dataset.committedStrokes)>n,n,{timeout:10000});clicks.push({gesture:'draw'});await click('#erase');await click('#paint');entry.workflow='draw confirmed; tool switch attempted; undo not yet verified';}
 const assertions={E02:'#allFeaturesPanel',F02:'[data-tool-panel="smartFill"] details[open]',L03:'#layerVectorMask[open]',L04:'#layerComps[open]',B02:'.workspace-details-pane',D03:'#exportDialog[open]',X05:'dialog[aria-label="画像から候補を出す"][open]',Z07:'body.illustro-focus-mode'}; if(/^Q(1[0-9]|2[01])$/.test(id))await page.locator('#featuresActions:visible').waitFor({timeout:3000});if(assertions[id])await page.locator(assertions[id]).first().waitFor({state:'visible',timeout:3000});

 }}
 entry.operation='route-reached';
 }catch(e){entry.operation='partial';entry.error=String(e).slice(0,1200);}
 try{
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));}); await page.waitForTimeout(300);
 const dom=await page.evaluate(()=>{
 const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return !!(r.width&&r.height&&s.visibility==='visible'&&s.display!=='none'&&!e.closest('[inert]'))};
 const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}};
 const describe=e=>{const s=getComputedStyle(e),r=box(e);let x=r.x+r.w/2,y=r.y+r.h/2;let top=x>=0&&x<innerWidth&&y>=0&&y<innerHeight?document.elementFromPoint(x,y):null;return {tag:e.tagName,id:e.id,cls:typeof e.className==='string'?e.className:'',label:e.getAttribute('aria-label')||e.labels?.[0]?.innerText||e.innerText?.trim().slice(0,160)||e.title||'',role:e.getAttribute('role'),type:e.getAttribute('type'),disabled:!!e.disabled,pressed:e.getAttribute('aria-pressed'),expanded:e.getAttribute('aria-expanded'),rect:r,color:s.color,background:s.backgroundColor,font:s.fontSize,weight:s.fontWeight,border:s.borderRadius,padding:s.padding,display:s.display,clipped:e.scrollWidth>e.clientWidth+2,centerHit:!!top&&(top===e||e.contains(top)),inViewport:x>=0&&x<innerWidth&&y>=0&&y<innerHeight}};
 const controls=[...document.querySelectorAll('button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab]')].filter(visible).map(describe);
 return {fontJapanese:document.fonts.check('14px "Noto Sans CJK JP"'),url:location.href,bodyClass:document.body.className,canvas:document.querySelector('#canvas')?box(document.querySelector('#canvas')):null,viewport:{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth},controls,regions:[...document.querySelectorAll('dialog[open],:popover-open,details[open],[data-tool-panel],#rightDock,#canvasArea,#workspace,#layerPage')].filter(visible).map(describe)};
 });
 await writeFile(out+'/'+key+'.json',JSON.stringify({...entry,dom,errors},null,2));
 await page.screenshot({path:out+'/'+key+'.png',timeout:15000});entry.capture=entry.operation==='route-reached'?'acquired':'failure-state-only';entry.controls=dom.controls.length;entry.smallControls=dom.controls.filter(x=>!x.disabled&&x.inViewport&&x.centerHit&&(x.rect.w<24||x.rect.h<24)).map(x=>({id:x.id,label:x.label,rect:x.rect}));entry.canvas=dom.canvas;
 }catch(e){entry.captureError=String(e).slice(0,800);}
 entry.errors=errors.slice(0,15);rows.push(entry);results.push(entry);
 console.log(JSON.stringify({key,operation:entry.operation,capture:entry.capture,controls:entry.controls,error:entry.error}));
 await writeFile(out+'/run-'+width+'.json',JSON.stringify(rows,null,2));
 await context.close();
 }
}
await Promise.all(sizes.map(check));await browser.close();
await writeFile(out+'/run-summary.json',JSON.stringify({sourceCommit:process.env.EXPECTED_COMMIT_SHA,runId:process.env.GITHUB_RUN_ID,results},null,2));
