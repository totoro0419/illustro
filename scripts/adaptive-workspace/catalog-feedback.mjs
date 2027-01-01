// Fresh, disposable profile only. Trigger an actual failed catalog transaction to
// verify that the retry applies only to the unsuccessful work.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1180,height:780},locale:'ja-JP',hasTouch:true});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(9000);
  const tap=s=>page.locator(s).tap();
  const cards=n=>page.waitForFunction(n=>document.querySelectorAll('#ihWorkGrid article').length===n,n);
  const idle=()=>page.waitForFunction(()=>!document.querySelector('#ihWorkGrid [aria-busy=true]'));
  const action=async(card,label)=>{
    await tap(card+' .ih-work-menu-toggle');
    await tap(card+' [data-work-action="'+label+'"]');
  };
  const url=new URL(process.argv[2]);url.hash='works';
  await page.goto(url.href);
  await page.waitForSelector('#ihWorksStart');
  const entries=[];
  for(const name of ['春','夏']){
    await tap(entries.length?'#ihAddWork':'#ihWorksStart');
    await tap('[data-ih-preset="512x384"] >> nth=0');
    await page.fill('#ihNewName',name);
    await tap('#ihNewCreate');
    await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
    const id=await page.locator('#canvas').getAttribute('data-document-id');
    entries.push('[data-work-id="'+id+'"]');
    await tap('#home');await tap('#ihNavWorks');await cards(entries.length);
  }
  const [first,last]=entries;
  await page.evaluate(reject=>{
    const put=IDBObjectStore.prototype.put;
    window.attempts=[];
    let fail=true;
    IDBObjectStore.prototype.put=function(...args){
      const [work]=args;
      if(this.name==='works'&&work.favorite){
        window.attempts.push(work.name);
        if(work.name===reject&&fail){fail=false;throw Error('テスト用の保存失敗');}
      }
      return put.apply(this,args);
    };
  },'夏');
  await action(first,'複数選択');
  await tap('#ihWorkSelectAll');
  await tap('#ihWorkFavoriteSelected');
  await page.waitForSelector('.ih-catalog-message:has-text("2件中1件")');
  assert.equal(await page.locator('#ihWorkGrid :checked').count(),1);
  assert.equal(await page.locator(first+' .ih-favorite-star').count(),1);
  await tap('.ih-catalog-message button:has-text("再試行")');await idle();
  await page.waitForSelector(last+' .ih-favorite-star');
  assert.deepEqual((await page.evaluate(()=>window.attempts)).sort(),['春','夏','夏'].sort());
  await tap('#ihOnlyFavorites');
  await action(first,'お気に入りを解除');await cards(1);
  await tap('.ih-catalog-message button:has-text("元に戻す")');await cards(2);await idle();
  await tap('#ihOnlyFavorites');
  await action(first,'整理する');
  await page.locator('.ih-organize input').first().fill('季節');
  await page.locator('.ih-organize input').last().fill('花,花,桜');
  await tap('.ih-organize button[type=submit]');await idle();
  await page.fill('#ihWorkSearch','桜');await cards(1);
  await tap('#ihClearFilters');await cards(2);
  await action(last,'名前を変更');
  await page.fill('[name=title]','夏の夜');
  await tap('dialog[open] button[type=submit]');await idle();
  await page.waitForSelector(last+' .ih-work-title:has-text("夏の夜")');
  await action(first,'ゴミ箱へ移動');await cards(1);
  await tap('.ih-catalog-message button:has-text("元に戻す")');await cards(2);
  await action(first,'複製');await cards(3);await idle();
  await page.reload();await cards(3);
  assert.equal(await page.locator('#ihWorkGrid .ih-favorite-star').count(),2);
  await page.waitForSelector(last+' .ih-work-title:has-text("夏の夜")');
  assert.deepEqual(errors,[]);
  console.log('Catalog: partial batch failure/retry, favorite filter+undo, tags, active rename, trash+undo and duplicate after reload.');
}finally{await browser.close();}
