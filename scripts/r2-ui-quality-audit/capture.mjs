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
['B02','5','ブラシ詳細',['#brushPage','button:text-is("ブラシ設定")']],['Z07','20','集中表示',['#viewActionsOpen','#c04FocusToggle']],['D03','17','書き出し',['#fileActionsOpen','#exportImage']],['X05','12','画像から候補',[],'command','画像から候補を出す','画像から候補を出す'],['H04','2','新規作品詳細',['#ihCanvasSetup > summary'],'new'],['W01','3','描画・消しゴム・取り消し',[],'workflow'],['W02','7','レイヤー追加と選択',['#layer'],'workflow'],['W03','5','筆太さと不透明度',[],'workflow'],['W04','20','集中表示と通常復帰',['#viewActionsOpen','#c04FocusToggle'],'workflow'],
["B03","5","ブラシ検索・管理",["#brushPage",".brush-disclosure > summary"],"route"],
["B04","5","筆圧曲線",["#brushPage","button:text-is(\"ブラシ設定\")","summary:text-is(\"筆圧に対する反応の曲線\")"],"route"],
["B05","5","ブラシ試し描き",["#brushPage","button:text-is(\"このブラシを試し描き\")"],"route"],
["G02","18","ショートカット",[".c04-shortcut-settings > summary"],"command","作業欄の設定","作業欄の設定"],
["G03","18","ツールバー設定",[".c04-toolbar-settings > summary"],"command","作業欄の設定","作業欄の設定"],
["G04","18","作業場保存",[],"command","作業欄の設定","作業欄の設定"],
["Q03","19","よく使う操作",["#allFeatures","#quickControllerOpen"],"route"],
["S03","9","コピー・貼り付け",["#allFeatures","#workspaceToggle","[aria-controls=\"documentBoxBody\"].box-toggle","#documentBoxBody .c06-clipboard-panel > summary"],"route"],
["D04","17","キャンバスサイズ",["#allFeatures","#workspaceToggle","[aria-controls=\"documentBoxBody\"].box-toggle","#canvasResizeStart"],"route"],
["V02","13","ベクター編集",["#shapes"],"route"],
["W05","6","色変更・通常描画へ復帰",["#colorPage"],"workflow"],
["W06","5","筆太さ・不透明度を変更",[],"workflow"],
...['drawing','fill-color-region','selection-transform','vector-text-shape','guides-rulers','layers-compositing','adjust-filter-retouch','reference-assets','history-automation','canvas-view','document-output','workspace-settings'].map((x,i)=>['Q'+(10+i),'19','機能分類 '+x,['#allFeatures','[data-category="'+x+'"]']])
];
const sizes=process.env.UI_AUDIT_MODE==='sixth'?[[1440,900],[800,1280],[390,844]]:process.env.UI_AUDIT_MODE==='followup'?[[1440,900],[800,1280],[390,844]]:process.env.UI_AUDIT_MODE==='pilot'?[[1440,900],[390,844]]:[[1440,900],[1280,800],[800,1280],[390,844]];
const prior=JSON.parse(await (await import('node:fs/promises')).readFile('docs/ui-audit/evidence/retry-46226009415/run-summary.json','utf8'));
const previousOk=new Set(prior.results.filter(x=>x.capture==='acquired').map(x=>x.key));
const pilotIds=new Set(['H01','H02','E01','E02','F02','L03','Q12','Q17','B02','Z07','W01']);
const followIds=new Set(['B01','B02','L04','F02','Q10','Q11','Q13','Q14','Q15','Q16','Q18','Q19','Q20','Q21','D03','H04','X05','W01','W02','W03','W04']);
const sixthIds=new Set(['C01','L02','T02','R01','R02','X01','X02','V01','M02','Y01','D01','D02','G01','Q02','Z01','Z02','E03','C02','L05','X03','B03','B04','B05','G02','G03','G04','Q03','S03','D04','V02','W05','W06']);
const results=[];
const browser=await chromium.launch({headless:true,channel:'chrome',args:['--no-sandbox','--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
async function check(size){
 const [width,height]=size;let context,page;let errors=[];
 async function fresh(){await page.goto(base+'?backend=webgl2',{waitUntil:'domcontentloaded',timeout:60000});await page.locator('#ihStart').waitFor({timeout:30000});}
 const rows=[];
 for(const [id,group,name,selectors,mode,query,label] of routes){
 const key=id+'-'+width+'x'+height;
 if(process.env.UI_AUDIT_MODE==='sixth'){if(!sixthIds.has(id))continue;if(width===800&&!['C01','R01','X01','M02','G02','B04','W06'].includes(id))continue;if(width===390&&!['C01','B05','G02','W05','W06'].includes(id))continue;}else if(process.env.UI_AUDIT_MODE==='followup'){if(!followIds.has(id))continue;if(width===390&&!['B01','B02','H04','W04'].includes(id))continue;if(width===800&&!['B02','L04','F02','D03','H04','W03'].includes(id))continue;}else if(process.env.UI_AUDIT_MODE==='pilot'?!pilotIds.has(id):previousOk.has(key)&&!['H01','H02','E01'].includes(id))continue;let clicks=[],entry={id,group,name,width,height,key,code:'not-reviewed',visual:'not-reviewed',capture:'not-acquired',operation:'not-run',clicks};
 context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:width<1440,isMobile:false});page=await context.newPage();page.setDefaultTimeout(7000);errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 try{
 await fresh();
 const click=async sel=>{let l=page.locator(sel).filter({visible:true}).first(); if(!await l.count()){entry.unavailableSelector=sel;throw Error('No visible target: '+sel);}let box=await l.boundingBox(); entry.attempt={selector:sel,box,hit:await l.evaluate(e=>{let r=e.getBoundingClientRect(),t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return t?{id:t.id,cls:String(t.className),tag:t.tagName}:null})}; if(width===390)await l.tap();else await l.click();clicks.push({selector:sel,box});};
 if(mode!=='home'){await click('#ihStart');
 if(mode==='new'){for(const sel of selectors){const loc=page.locator(sel).first(); if(!await loc.evaluate(e=>e.parentElement.open))await click(sel);}}
 if(mode!=='new'){const setup=page.locator('#ihCanvasSetup');if(!await setup.evaluate(e=>e.open))await click('#ihCanvasSetup > summary');await page.locator('#ihNewWidth').fill('512');await page.locator('#ihNewHeight').fill('384');// default transparent background already selected; no hidden control interaction
 if(await page.locator('#ihNewBackground').inputValue()!=='transparent')throw Error('Unexpected fixture default');await click('#ihNewCreate');await page.waitForFunction(()=>!document.querySelector('#brush')?.disabled&&document.querySelector('#canvas')?.dataset.documentWidth==='512',undefined,{timeout:30000});
 if(mode==='search'||mode==='command'){await page.keyboard.press('Control+k');clicks.push({key:'Control+k'});await page.locator('#commandSearchDialog').waitFor({state:'visible'});if(mode==='command'){await page.locator('#commandSearchDialog input[type=search]').fill(query);let l=page.locator('#commandSearchDialog .c04-command-run').filter({hasText:label}).first();await l.click();clicks.push({command:label});}}
 for(const sel of selectors){if(sel==='#colorPage'&&width===390&&await page.locator('#dockCompactToggle').getAttribute('aria-expanded')!=='true')await click('#dockCompactToggle');if(sel.includes('summary')||sel.includes('.box-toggle')){const l=page.locator(sel).filter({visible:true}).first();if(await l.count()&&await l.evaluate(e=>e.tagName==='SUMMARY'&&e.parentElement.open||e.classList.contains('box-toggle')&&e.getAttribute('aria-expanded')==='true'))continue;}if(sel==='#brushPage'){if(width===390&&await page.locator('#dockCompactToggle').getAttribute('aria-expanded')!=='true')await click('#dockCompactToggle');if(await page.locator('#brushPage').getAttribute('aria-expanded')==='true')continue;}await click(sel);if(/^#[A-Za-z][\w-]*$/.test(sel)){let tool=sel.slice(1);let p=page.locator('[data-tool-panel="'+tool+'"]:visible').first();if(await p.count()&&await p.evaluate(e=>e.tagName==='DETAILS'&&!e.open))await p.locator(':scope > summary').click();}}
 if(mode==='workflow'){
 const c=page.locator('#canvas'),rev=()=>c.getAttribute('data-revision-id'),idle=()=>page.waitForFunction(()=>document.querySelector('#canvas')?.dataset.historyBusy==='false',undefined,{timeout:15000});
 if(id==='W01'){const b=await c.boundingBox(),before=await rev();await page.mouse.move(b.x+b.width*.4,b.y+b.height*.4);await page.mouse.down();await page.mouse.move(b.x+b.width*.6,b.y+b.height*.6,{steps:14});await page.mouse.up();await page.waitForFunction(v=>document.querySelector('#canvas').dataset.revisionId!==v,before,{timeout:15000});await idle();const drawn=await rev();clicks.push({gesture:'draw'});await click('#erase');if(await page.locator('#erase').getAttribute('aria-pressed')!=='true')throw Error('eraser selection not confirmed');const eb=await c.boundingBox();await page.mouse.move(eb.x+eb.width*.47,eb.y+eb.height*.47);await page.mouse.down();await page.mouse.move(eb.x+eb.width*.53,eb.y+eb.height*.53,{steps:14});await page.mouse.up();await page.waitForFunction(v=>document.querySelector('#canvas').dataset.revisionId!==v,drawn,{timeout:15000});await idle();const erased=await rev();clicks.push({gesture:'erase'});await click('#undo');await page.waitForFunction(v=>document.querySelector('#canvas').dataset.revisionId===v,drawn,{timeout:15000});await idle();await click('#redo');await page.waitForFunction(v=>document.querySelector('#canvas').dataset.revisionId===v,erased,{timeout:15000});await idle();await click('#paint');if(await page.locator('#paint').getAttribute('aria-pressed')!=='true')throw Error('brush restoration not confirmed');entry.workflow='complete: draw, erase, undo, redo, return to brush (revision verification; not pixel comparison)';}
 if(id==='W02'){const rows=page.locator('#layerPage [data-layer-id]:visible');const old=await rows.count();await click('#addLayerPage');await page.waitForFunction(n=>document.querySelectorAll('#layerPage [data-layer-id]').length>n,old,{timeout:10000});entry.workflow='partial: layer added; selection and movement not verified';}
 if(id==='W03'){const num=page.locator('#sizeNumber');if(!await num.isVisible())throw Error('size number not visible');await num.fill('32');await num.press('Enter');if(Number(await num.inputValue())!==32)throw Error('size not changed');clicks.push({input:'#sizeNumber',value:32});entry.workflow='partial: brush size changed, opacity not yet verified';}
 if(id==='W05'){entry.workflow='partial: color panel opened, color change not verified';}
 if(id==='W06'){const num=page.locator('#sizeNumber');if(!await num.isVisible())throw Error('size number not visible');await num.fill('32');await num.press('Enter');if(Number(await num.inputValue())!==32)throw Error('size change not confirmed');clicks.push({input:'#sizeNumber',value:32});entry.workflow='partial: size changed, opacity not verified';}
 if(id==='W04'){await page.locator('body.illustro-focus-mode').waitFor();await click('#c04FocusExit');await page.waitForFunction(()=>!document.body.classList.contains('illustro-focus-mode'));entry.workflow='complete: enter focus, return to normal';}
 }
 const assertions={C01:'#colorBoxBody:visible',L02:'#layerActionsMenu:popover-open',T02:'[data-tool-panel="transform"]:visible',R01:'[data-tool-panel="shapes"]:visible',R02:'[data-tool-panel="rulers"]:visible',X01:'#effectsBoxBody:visible',X02:'[data-tool-panel="smudge"]:visible',M02:'#referenceBoxBody:visible',G01:'#workspaceBoxBody:visible',D01:'#fileActions:popover-open',D02:'#documentInfoDialog[open]',Q02:'#viewActions:popover-open',Z01:'#navigatorBoxBody:visible',B03:'.brush-disclosure[open]',B04:'summary:text-is("筆圧に対する反応の曲線")',B05:'#sharedBrushTestPad[open]',G02:'.c04-shortcut-settings[open]',G03:'.c04-toolbar-settings[open]',G04:'.c04-workspace-settings:visible',S03:'#documentBoxBody .c06-clipboard-panel[open]',D04:'#geometryDialog[open]',E02:'#allFeaturesPanel',F02:'[data-tool-panel="smartFill"] details[open]',L03:'#layerVectorMask[open]',L04:'#layerComps[open]',B01:'#brushBoxBody:visible',B02:'.workspace-details-pane:not([hidden])',D03:'#exportDialog[open]',X05:'dialog[aria-label="画像から候補を出す"][open]',Z07:'body.illustro-focus-mode'}; if(/^Q(1[0-9]|2[01])$/.test(id))await page.locator('#featuresActions:visible').waitFor({timeout:3000});if(assertions[id])await page.locator(assertions[id]).first().waitFor({state:'visible',timeout:3000});

 }}
 entry.operation='route-reached';
 }catch(e){entry.operation='partial';entry.error=String(e).slice(0,1200);}
 try{
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));}); await page.waitForTimeout(400);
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
