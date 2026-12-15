"""Stage 8 group 2: numeric UI, semantic operation icons and dock details."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def check(browser,url,width,height,touch):
    p=browser.new_page(viewport={"width":width,"height":height},locale="ja-JP",has_touch=touch)
    p.set_default_timeout(15000)
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    l=p.locator
    try:
        p.goto(url)
        p.click("#ihStart")
        if not p.is_visible("#ihNewWidth"):p.click("#ihCanvasSetup > summary")
        p.click('[data-ih-preset="512x384"]');p.click("#ihNewCreate")
        p.wait_for_function("!document.querySelector('#app').inert&&!document.querySelector('#save').disabled")
        # Actual app keypad taps, not native input injection.
        def key(k):
            l('#studioNumberPad [data-key="'+k+'"]').first.click()
        def enter(field,value):
            field.click()
            expect(l("#studioNumberPad")).to_be_visible()
            expect(field).to_have_attribute("inputmode","none")
            assert p.evaluate("!document.activeElement.matches('input,textarea,[contenteditable=true]')")
            key("clear")
            for ch in value:key("sign" if ch=="-" else ch)
            key("ok")
            expect(l("#studioNumberPad")).to_be_hidden()
        p.click("#viewActionsOpen")
        f=l("#zoomPercent");enter(f,"125")
        expect(l("#studioZoom")).to_contain_text("125")
        f.click();key("plus");key("ok")
        expect(f).to_have_value("125.1")
        f.click();p.keyboard.press("Shift+ArrowUp");p.keyboard.press("Enter")
        expect(f).to_have_value("126.1")
        f.click();key("clear")
        for ch in "6401":key(ch)
        expect(l("#studioNumberPad [data-key=ok]")).to_be_disabled()
        key("cancel");expect(f).to_have_value("126.1")
        enter(f,"100")
        angle=l("#angleDegree");enter(angle,"-15")
        expect(angle).to_have_value("-15")
        enter(angle,"0")
        p.keyboard.press("Escape")
        assert p.evaluate("[...document.querySelectorAll('input[type=number]')].every(e=>e.inputMode==='none')")
        p.click("#sizeNumber")
        expect(l("#studioNumberPad")).to_be_visible()
        p.screenshot(path=f"evidence/group2-keypad-{width}x{height}.png")
        key("cancel")
        # Layer operations are in a dock child, not in the top layer.
        p.click("#studioLayerTarget");dock=l("#rightDock")
        original_width=dock.bounding_box()["width"]
        p.click("#layerSettingsTrigger")
        pane=l(".workspace-details-pane[data-owner-panel=layers]")
        expect(pane).to_be_visible()
        if width>=760:
            expect(l('#layerPage')).to_be_visible()
            assert dock.bounding_box()['width']>original_width+60
            parent=l('#layerPage').bounding_box();child=pane.bounding_box()
            assert parent['x']+parent['width']<=child['x']+2,(parent,child)
        else:assert dock.bounding_box()['width']<=original_width+2
        rail=l(".rail").bounding_box();r=dock.bounding_box()
        assert r["x"]>=rail["x"]+rail["width"]-1,(rail,r)
        assert r['width']<=width-rail['width']-100+2 if width>=760 else r['width']<=width*.74+2,(width,r)
        expect(l("#layerActionsMenu")).to_be_visible()
        assert l("#layerActionsMenu").evaluate("e=>!e.hasAttribute('popover') && !!e.closest('#rightDock .workspace-details-pane')")
        for id in ["duplicateLayer","mergeLayerDown","mergeVisibleLayers","deleteLayer","moveLayerUp","moveLayerDown","layerDestination","layerBatchLock"]:
            expect(l("#"+id+" .ui-icon")).to_have_count(1)
        expect(l("#duplicateLayer")).to_be_visible()
        before=l("#layerPageList .layer-entry").count()
        if l("#duplicateLayer").is_enabled():
            p.click("#duplicateLayer")
            expect(l("#layerPageList .layer-entry")).to_have_count(before+1)
        l("#layerVectorMask > summary").click()
        expect(pane.locator("header strong")).to_have_text("レイヤーマスク")
        expect(l("#pixelMaskAdd")).to_be_visible()
        p.click("#layerDetailBack") if l("#layerDetailBack").count() else l(".layer-detail-back").click()
        expect(pane.locator("header strong")).to_have_text("レイヤー操作")
        # The pane and five-button strip share the actual right-dock width.
        p.wait_for_function("""() => Math.abs(document.querySelector('#rightDock').getBoundingClientRect().width-document.querySelector('.fixed-workspace-actions').getBoundingClientRect().width)<=2""")
        p.screenshot(path=f"evidence/group2-layer-{width}x{height}.png")
        pane.locator(".workspace-detail-close").click()
        expect(pane).to_be_hidden()
        expect(l("#layerPage")).to_be_visible()
        p.click("#closeLayerPage")
        p.click("#paint")
        if not l(".workspace-details-pane[data-owner-panel=brushBox]").is_visible():p.click("#paint")
        brush=l(".workspace-details-pane[data-owner-panel=brushBox]")
        expect(brush).to_be_visible()
        expect(brush.locator("header strong")).to_have_text("ブラシ設定")
        if width>=760:
            expect(l('#workspace')).to_be_visible()
            parent=l('#workspace').bounding_box();child=brush.bounding_box()
            assert parent['x']+parent['width']<=child['x']+2,(parent,child)
        assert brush.locator("input[type=number]").count()>5
        expect(l(".rail")).to_be_visible()
        p.screenshot(path=f"evidence/group2-brush-{width}x{height}.png")
        brush.locator(".workspace-detail-close").click()
        expect(brush).to_be_hidden()
        expect(l(".brush-catalog")).to_be_visible()
        assert not errors,errors
        print(f"PASS {width}x{height}: app-owned numeric keypad, no IME focus, bounded stepping, operation icons, independent layer and brush details")
    finally:
        p.close()

if __name__=="__main__":
    Path("evidence").mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=["--no-sandbox"])
        for w,h,t in [(1440,900,False),(1024,768,True),(918,424,True),(393,850,True)]:
            check(browser,sys.argv[1],w,h,t)
        browser.close()
