"""Run with URL and expected source SHA. Uses disposable browser contexts only.
Dependencies: Playwright for Python and Pillow. The file picker uses sandboxed OPFS.
"""
from hashlib import sha256
from os import getenv
from sys import argv
from PIL import Image
from playwright.sync_api import sync_playwright

url,expected=argv[1:3]
assert url.endswith('/') and len(expected)==40
def launch_editor(browser):
    page=browser.new_page(viewport={'width':1360,'height':880},locale='ja-JP')
    page.set_default_timeout(60000)
    page.add_init_script("""
      window.q=s=>document.querySelector(s);
      window.showSaveFilePicker=async()=>{
        if(window.failOnce){window.failOnce=false;throw new Error('テスト用の保存失敗');}
        return (await navigator.storage.getDirectory()).getFileHandle('test.illustro',{create:true});
      };
    """)
    page.goto(url+'?verify='+expected,wait_until='domcontentloaded')
    page.click('#ihStart')
    meta=page.evaluate("fetch('./release.json?live='+Date.now()).then(r=>r.json())")
    assert meta['sourceCommit']==expected,meta
    print(meta,page.evaluate("performance.getEntriesByType('resource').map(r=>r.name).filter(n=>n.includes('main-'))"))
    return page

def export(page,step):
    page.click('#studioExport')
    with page.expect_download(timeout=150000) as download:
        page.click('#exportRun')
    with Image.open(download.value.path()) as image:
        assert image.format=='PNG' and image.size==(720,640)
        pixels=image.convert('RGBA')
        digest=sha256(pixels.tobytes()).hexdigest()
        assert any(lo!=hi for lo,hi in pixels.getextrema())
        print(step,image.size,pixels.getbbox(),digest)
        return digest

def ready(page):
    page.wait_for_function("q('#ihApp').hidden&&!q('#app').inert&&!q('#save').disabled")

def test_routes(page):
    page.click('#commandSearchOpen')
    missing=page.evaluate("""async()=>{
      const missing=[],input=q('#commandSearchDialog input[type=search]');
      for(let i=1;i<=924;i++){
        input.value='CAP-'+String(i).padStart(4,'0');
        input.dispatchEvent(new Event('input',{bubbles:true}));
        const rows=q('#commandSearchDialog').querySelectorAll('.c04-command-run');
        if(rows.length!==1)missing.push([i,rows.length]);
        if(i%24===0)await new Promise(requestAnimationFrame);
      }
      return missing;
    }""")
    # Explicit removals in stage 7: scratch pad and image analysis.
    removed=[117,119,*range(620,629),*range(632,644),831] if not page.locator('[data-command=test]').count() else [117,119]
    assert missing==[[i,0] for i in removed],missing
    page.keyboard.press('Escape')
    page.locator('#commandSearchDialog').wait_for(state='hidden')
    print(924-len(removed),'search matches, retired',removed)

def catalog(page):
    import csv
    from pathlib import Path
    ledger=Path(__file__).resolve().parents[2]/'docs/action-workspace/stage5/routes.csv'
    with ledger.open(encoding='utf-8-sig') as file:
        rows={row[0]:row for row in csv.reader(file)}
    def choose(i):
        key=f'CAP-{i:04d}'
        page.click('#commandSearchOpen')
        page.fill('#commandSearchDialog input[type=search]',key)
        page.click('.c04-command-run')
        return rows[key]
    # Draw the erasers through existing paint, rather than testing on an empty layer.
    for i in [1,2,3,4,5,8,9,10,11,6,7]:
        row=choose(i)
        name=page.eval_on_selector('#brush','s=>s.selectedOptions[0].label')
        assert row[5].split('：')[1] in name,(row[0],name)
        before=page.get_attribute('#saveState','data-protected-through')
        y=260+25*i if i not in [6,7] else 285 if i==6 else 310
        page.mouse.move(330,y)
        page.mouse.down()
        page.mouse.move(540,y,steps=10)
        page.mouse.up()
        page.wait_for_function("""old=>q('#saveState').dataset.protectedThrough!==old&&
            q('#saveState').dataset.autosavePending==='false'""",arg=before)
        print(row[0],name)
    export(page,'brushes')
    for i in range(46,71):
        row=choose(i)
        page.wait_for_function("mode=>q('#layerBlendChoice').value===mode",arg=row[6])
        page.wait_for_function("q('#saveState').dataset.autosavePending==='false'")
    print('25 blend modes selected')

def test_run(browser):
    p=launch_editor(browser)
    if not p.locator('#ihNewWidth').is_visible():
        p.click('#ihCanvasSetup > summary')
    for field,n in [('Width',720),('Height',640)]:
        p.locator('#ihNew'+field).fill(str(n))
    p.click('#ihNewCreate')
    ready(p)
    assert p.get_attribute('#canvas','data-commit')==expected
    p.click('#studioBrush')
    p.click('[data-brush-id=foundation-pencil]')
    p.click('[data-action-id=paint]')
    p.mouse.move(360,350)
    p.mouse.down()
    p.mouse.move(580,440,steps=12)
    p.mouse.up()
    p.locator('#studioStroke').wait_for(state='visible')
    p.click('#undo')
    p.wait_for_function("!q('#redo').disabled")
    p.click('#redo')
    p.wait_for_function("q('#status').textContent.includes('やり直しました')")
    p.evaluate('window.failOnce=true')
    p.click('#save')
    p.wait_for_function("q('#status').textContent.includes('テスト用の保存失敗')")
    p.click('#save')
    p.wait_for_function("q('#status').textContent.includes('保存先の内容を確認済み')")
    data=bytes(p.evaluate("""async()=>{
        const handle=await showSaveFilePicker();
        return Array.from(new Uint8Array(await (await handle.getFile()).arrayBuffer()));
    }"""))
    print('verified save after retry',len(data))
    original=export(p,'original')
    p.evaluate("""async()=>{
        const writer=await (await showSaveFilePicker()).createWritable();
        await writer.write('independent version');await writer.close();
    }""")
    p.click('#save')
    conflict=p.get_by_role('dialog',name='保存先に別の版があります')
    conflict.get_by_role('button',name='閉じる').click()
    assert p.evaluate("async()=> (await (await showSaveFilePicker()).getFile()).text()")=='independent version'
    print('external version preserved')
    p.click('#home')
    p.click('#ihNavWorks')
    p.click('.ih-work-menu-toggle')
    p.locator('.ih-work-menu:popover-open button').first.wait_for()
    p.keyboard.press('Escape')
    p.click('.ih-work-preview')
    ready(p)
    assert export(p,'library')==original
    p.close()
    p=launch_editor(browser)
    p.keyboard.press('Escape')
    p.locator('#openFile').set_input_files(dict(name='reopen.illustro',mimeType='application/octet-stream',buffer=data))
    ready(p)
    assert export(p,'file')==original
    test_routes(p)
    p.click('#studioZoom')
    p.locator('#navigatorBoxBody').wait_for()
    p.click('[data-action-id=selection]')
    for action,label in [('all','720×640'),('invert','空'),('undoSelection','720×640'),('redoSelection','空'),('clear','選択なし')]:
        p.click('#studioContext [data-command='+action+']')
        p.wait_for_function("value=>q('#c04ContextSelection').textContent.includes(value)",arg=label)
    print('zoom, invert selection, undo, redo, clear')
    p.click('[data-action-id=paint]')
    catalog(p)
    p.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=getenv('CHROMIUM'),args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    try:
        test_run(browser)
    finally:
        browser.close()
