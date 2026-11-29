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
['L03','7','マスク',['#layer','#layerVectorMask > summary']],['L04','7','表示案',['#layer','#layerComps > summary']],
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
...['drawing','fill-color-region','selection-transform','vector-text-shape','guides-rulers','layers-compositing','adjust-filter-retouch','reference-assets','history-automation','canvas-view','document-output','workspace-settings'].map((x,i)=>['Q'+(10+i),'19','機能分類 '+x,['#allFeatures','[data-category="'+x+'"]']])
];
const sizes=[[1440,900],[1280,800],[800,1280],[390,844]];
const results=[];
const browser=await chromium.launch({headless:true,channel:'chrome',args:['--no-sandbox','--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
async function check(size){
 const [width,height]=size;let context,page;let errors=[];
 async function fresh(){await page.goto(base+'?backend=webgl2',{waitUntil:'domcontentloaded',timeout:60000});await page.locator('#ihStart').waitFor({timeout:30000});}
 const rows=[];
 for(const [id,group,name,selectors,mode,query,label] of routes){
 const key=id+'-'+width+'x'+height;let clicks=[],entry={id,group,name,width,height,key,code:'not-reviewed',visual:'not-reviewed',capture:'not-acquired',operation:'not-run',clicks};
 context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:width<1440,isMobile:false});page=await context.newPage();page.setDefaultTimeout(7000);errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 try{
 await fresh();
 const click=async sel=>{let l=page.locator(sel).first();let box=await l.boundingBox();await l.click();clicks.push({selector:sel,box});};
 if(mode!=='home'){await click('#ihStart');
 if(mode!=='new'){const setup=page.locator('#ihCanvasSetup');if(!await setup.evaluate(e=>e.open))await click('#ihCanvasSetup > summary');await page.locator('#ihNewWidth').fill('512');await page.locator('#ihNewHeight').fill('384');await page.locator('#ihNewBackground').selectOption('transparent',{force:true});await click('#ihNewCreate');await page.waitForFunction(()=>!document.querySelector('#brush')?.disabled&&document.querySelector('#canvas')?.dataset.documentWidth==='512',undefined,{timeout:30000});
 if(mode==='search'||mode==='command'){await page.keyboard.press('Control+k');clicks.push({key:'Control+k'});await page.locator('#commandSearchDialog').waitFor({state:'visible'});if(mode==='command'){await page.locator('#commandSearchDialog input[type=search]').fill(query);let l=page.locator('#commandSearchDialog .c04-command-run').filter({hasText:label}).first();await l.click();clicks.push({command:label});}}
 for(const sel of selectors){await click(sel);let tool=sel.slice(1);let p=page.locator('[data-tool-panel="'+tool+'"]').first();if(await p.isVisible()&&await p.evaluate(e=>e.tagName==='DETAILS'&&!e.open))await p.locator(':scope > summary').click();}
 }}
 entry.operation='route-reached';
 }catch(e){entry.operation='partial';entry.error=String(e).slice(0,1200);}
 try{
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const dom=await page.evaluate(()=>{
 const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return !!(r.width&&r.height&&s.visibility==='visible'&&s.display!=='none'&&!e.closest('[inert]'))};
 const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}};
 const describe=e=>{const s=getComputedStyle(e),r=box(e);let x=r.x+r.w/2,y=r.y+r.h/2;let top=x>=0&&x<innerWidth&&y>=0&&y<innerHeight?document.elementFromPoint(x,y):null;return {tag:e.tagName,id:e.id,cls:typeof e.className==='string'?e.className:'',label:e.getAttribute('aria-label')||e.labels?.[0]?.innerText||e.innerText?.trim().slice(0,160)||e.title||'',role:e.getAttribute('role'),type:e.getAttribute('type'),disabled:!!e.disabled,pressed:e.getAttribute('aria-pressed'),expanded:e.getAttribute('aria-expanded'),rect:r,color:s.color,background:s.backgroundColor,font:s.fontSize,weight:s.fontWeight,border:s.borderRadius,padding:s.padding,display:s.display,clipped:e.scrollWidth>e.clientWidth+2,centerHit:!!top&&(top===e||e.contains(top)),inViewport:x>=0&&x<innerWidth&&y>=0&&y<innerHeight}};
 const controls=[...document.querySelectorAll('button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab]')].filter(visible).map(describe);
 return {url:location.href,bodyClass:document.body.className,canvas:document.querySelector('#canvas')?box(document.querySelector('#canvas')):null,viewport:{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth},controls,regions:[...document.querySelectorAll('dialog[open],:popover-open,details[open],[data-tool-panel],#rightDock,#canvasArea,#workspace,#layerPage')].filter(visible).map(describe)};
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
