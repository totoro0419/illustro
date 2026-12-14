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
        # Numeric controls keep their real field, step constraints and handlers.
        p.click("#viewActionsOpen")
        f=l("#zoomPercent");f.fill("125");f.press("Tab")
        expect(l("#studioZoom")).to_contain_text("125")
        f.click()
        expect(l(".studio-number-stepper")).to_be_visible()
        before=float(f.input_value())
        l(".studio-number-stepper button").last.click()
        assert abs(float(f.input_value())-before-.1)<.00001
        expect(l("#studioZoom")).to_contain_text("125.1")
        p.evaluate("""() => {
            window.numberEvents=[];
            for(const type of ['keydown','keyup','input','change'])window.addEventListener(type,e=>{
                if(e.target.id==='zoomPercent')window.numberEvents.push([type,e.key,e.shiftKey,e.target.value]);
            },true);
        }""")
        f.focus()
        assert f.evaluate("e=>document.activeElement===e"),p.evaluate("document.activeElement?.outerHTML.slice(0,300)")
        p.keyboard.down("Shift");p.keyboard.press("ArrowUp");p.keyboard.up("Shift")
        actual=float(f.input_value())
        assert abs(actual-before-1.1)<.00001,(before,actual,p.evaluate("window.numberEvents"))
        expect(l("#studioZoom")).to_contain_text("126.1")
        f.fill("6400")
        l(".studio-number-stepper button").last.click()
        assert float(f.input_value())<=6400, f.input_value()
        f.fill("100");f.press("Tab")
        expect(l("#studioZoom")).to_contain_text("100")
        angle=l("#angleDegree");angle.fill("0");angle.press("Tab");angle.click()
        p.keyboard.press("ArrowUp")
        expect(angle).to_have_value("1")
        p.keyboard.press("Shift+ArrowUp")
        expect(angle).to_have_value("11")
        angle.fill("0");angle.press("Tab")
        p.keyboard.press("Escape")
        # Layer operations are in a dock child, not in the top layer.
        p.click("#studioLayerTarget");p.click("#layerSettingsTrigger")
        pane=l(".workspace-details-pane[data-owner-panel=layers]")
        expect(pane).to_be_visible()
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
        assert brush.locator("input[type=number]").count()>5
        expect(l(".rail")).to_be_visible()
        p.screenshot(path=f"evidence/group2-brush-{width}x{height}.png")
        brush.locator(".workspace-detail-close").click()
        expect(brush).to_be_hidden()
        expect(l(".brush-catalog")).to_be_visible()
        assert not errors,errors
        print(f"PASS {width}x{height}: custom stepper, direct number entry, bounded stepping, operation icons, independent layer and brush details")
    finally:
        p.close()

if __name__=="__main__":
    Path("evidence").mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=["--no-sandbox"])
        for w,h,t in [(1440,900,False),(1024,768,True),(393,850,True)]:
            check(browser,sys.argv[1],w,h,t)
        browser.close()
