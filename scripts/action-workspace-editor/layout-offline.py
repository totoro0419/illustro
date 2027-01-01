"""Stage 6 targeted acceptance on the real build; disposable browser context."""
from os import getenv
from sys import argv
from hashlib import sha256
from PIL import Image
from playwright.sync_api import sync_playwright, expect

url, commit = argv[1:3]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=getenv('CHROMIUM'), args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    context = browser.new_context(viewport={'width':1360,'height':880},locale='ja-JP')
    p = context.new_page()
    p.set_default_timeout(45000)
    p.goto(url,wait_until='domcontentloaded')
    p.click('#ihStart')
    if not p.locator('#ihNewWidth').is_visible():
        p.click('#ihCanvasSetup > summary')
    p.fill('#ihNewWidth','720')
    p.fill('#ihNewHeight','640')
    p.click('#ihNewCreate')
    ready = "!document.querySelector('#app').inert&&!document.querySelector('#save').disabled"
    p.wait_for_function(ready)
    assert p.get_attribute('#canvas','data-commit') == commit
    p.locator('#studioTarget').get_by_role('button',name='色',exact=True).click()
    box = p.locator('.workspace-box[data-box-id="right.color"]')
    box.locator('.box-more').click()
    box.locator('.c04-float-menu').click()
    expect(box).to_have_class(__import__('re').compile('c04-panel-float'))
    expect(box).to_be_visible()
    pos = lambda: p.evaluate("JSON.parse(localStorage.getItem('illustro.c04.floating-panels.v1')).find(x=>x.id==='right.color')")
    before = pos()
    box.locator('.c04-float-handle').press('ArrowLeft')
    assert pos()['x'] != before['x'], (before,pos())
    p.locator('.topbar').get_by_role('button',name='設定',exact=True).click()
    expect(box).to_be_visible()
    expect(p.locator('[data-placeholder-for="right.color"]')).to_be_hidden()
    p.get_by_role('textbox',name='保存する作業場の名前').fill('stage6 layout')
    p.get_by_role('button',name='今の配置を保存',exact=True).click()
    profile = p.evaluate("JSON.parse(localStorage.getItem('illustro.c04.workspace.profiles.v1')).profiles.find(p=>p.name==='stage6 layout').layout")
    assert profile['expanded']['right.color'] is True and any(f['id']=='right.color' for f in profile['floats']), profile
    box.locator('.c04-float-return').click()
    expect(box).not_to_have_class(__import__('re').compile('c04-panel-float'))
    p.get_by_role('button',name='この配置に戻す',exact=True).click()
    p.get_by_role('button',name='この配置を使う',exact=True).click()
    expect(box).to_have_class(__import__('re').compile('c04-panel-float'))
    expect(box).to_be_visible()
    assert pos() == next(f for f in profile['floats'] if f['id']=='right.color'), (pos(),profile)
    # The earlier regression allowed the floating panel to cover this button.
    assert box.bounding_box()['y'] >= p.locator('#studioTarget').bounding_box()['y']+p.locator('#studioTarget').bounding_box()['height']
    p.click('#c04FocusToggle')
    expect(box).to_be_hidden()
    p.click('#c04FocusQuick')
    expect(p.locator('#quickControllerPanel')).to_be_visible()
    p.keyboard.press('Escape')
    expect(p.locator('#quickControllerPanel')).to_be_hidden()
    expect(p.locator('#c04FocusExit')).to_be_visible()
    p.click('#c04FocusExit')
    expect(box).to_be_visible()
    box.locator('.c04-float-return').click()
    print('PASS floating panel movement, saved expanded state, position restore, focus and quick Escape',flush=True)
    p.click('[data-action-id=paint]')
    old = p.get_attribute('#saveState','data-protected-through')
    p.mouse.move(360,350)
    p.mouse.down()
    p.mouse.move(580,440,steps=12)
    p.mouse.up()
    p.wait_for_function("old=>document.querySelector('#saveState').dataset.protectedThrough!==old&&document.querySelector('#saveState').dataset.autosavePending==='false'",arg=old)
    def pixels():
        p.click('#studioExport')
        with p.expect_download(timeout=150000) as d:
            p.click('#exportRun')
        with Image.open(d.value.path()) as im:
            rgba=im.convert('RGBA')
            assert rgba.size==(720,640) and rgba.getbbox()
            return sha256(rgba.tobytes()).hexdigest()
    expected=pixels()
    p.wait_for_function("navigator.serviceWorker.controller!==null",timeout=90000)
    context.set_offline(True)
    p.reload(wait_until='domcontentloaded')
    p.locator('#ihNavWorks').wait_for(state='visible')
    if p.locator('#ihNewDialog').is_visible():
        p.keyboard.press('Escape')
        expect(p.locator('#ihNewDialog')).to_be_hidden()
    p.click('#ihNavWorks')
    p.click('.ih-work-preview')
    p.wait_for_function(ready)
    assert pixels()==expected
    print('PASS offline reload, reopen and identical PNG pixels on secure loopback',expected,flush=True)
    browser.close()
