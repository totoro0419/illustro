"""Stage 8 group 1: actual Chromium operations and responsive layout."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def check(browser, url, width, height, touch):
    p=browser.new_page(viewport={"width":width,"height":height},locale="ja-JP",has_touch=touch)
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.set_default_timeout(15000)
    l=p.locator
    try:
        p.goto(url)
        p.click("#ihStart")
        if not p.is_visible("#ihNewWidth"):p.click("#ihCanvasSetup > summary")
        p.click('[data-ih-preset="512x384"]')
        p.click("#ihNewCreate")
        p.wait_for_function("!document.querySelector('#app').inert&&!document.querySelector('#save').disabled")
        expect(l(".rail")).to_be_visible()
        expect(l(".fixed-workspace-actions > button")).to_have_count(2)
        assert l(".fixed-workspace-actions > button").evaluate_all("bs=>bs.map(b=>b.id)") == ["undo","redo"]
        expect(l("#undo")).to_be_visible()
        expect(l("#redo")).to_be_visible()
        for tool in ["paint","smartFill","selection","shapes","adjust"]:
            p.click("[data-action-id="+tool+"]")
            expect(l("#layerPage")).to_be_hidden()
            expect(l(".rail")).to_be_visible()
        p.click("#studioLayerTarget")
        expect(l("#layerPage")).to_be_visible()
        expect(l("#layerPageList .layer-entry").first).to_be_visible()
        p.click("#closeLayerPage")
        expect(l("#layerPage")).to_be_hidden()
        p.click("[data-action-id=paint]")
        if touch and p.is_visible("#studioDismiss"):p.click("#studioDismiss")
        p.click("#viewActionsOpen")
        for id in ["flipH","flipV"]:
            expect(l("#"+id)).to_be_visible()
            p.click("#"+id)
            expect(l("#"+id)).to_have_attribute("aria-pressed","true")
            p.click("#"+id)
            expect(l("#"+id)).to_have_attribute("aria-pressed","false")
        p.keyboard.press("Escape")
        p.click("[data-action-id=paint]")
        if width<1100 and p.is_visible("#studioDismiss"):p.click("#studioDismiss")
        canvas=l("#canvas")
        before=canvas.get_attribute("data-revision-id")
        r=l(".surface").bounding_box()
        x=r["x"]+r["width"]*.5;y=r["y"]+r["height"]*.5
        p.mouse.move(x-15,y);p.mouse.down();p.mouse.move(x+15,y,steps=10);p.mouse.up()
        expect(canvas).not_to_have_attribute("data-revision-id",before or "")
        after=canvas.get_attribute("data-revision-id")
        p.click("#undo")
        expect(canvas).to_have_attribute("data-revision-id",before)
        p.click("#redo")
        expect(canvas).to_have_attribute("data-revision-id",after)
        rail=l(".rail").bounding_box()
        bar=l(".drawing-controls").bounding_box()
        history=l(".fixed-workspace-actions").bounding_box()
        assert rail["width"]<=64 and rail["width"]>=40,rail
        assert bar["x"]>=rail["x"]+rail["width"]-2,(rail,bar)
        assert bar["x"]+bar["width"]<=history["x"]+2,(bar,history)
        assert history["x"]+history["width"]<=width+1,history
        assert history["y"]+history["height"]<=height+1,history
        assert bar["height"]<=75,bar
        p.screenshot(path=f"evidence/group1-{width}x{height}.png")
        assert not errors,errors
        print(f"PASS {width}x{height}: layer visibility, persistent rail, history, flip, bottom geometry")
    finally:
        p.close()

if __name__=="__main__":
    Path("evidence").mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=["--no-sandbox"])
        for w,h,t in [(1440,900,False),(1024,768,True),(393,850,True)]:
            check(browser,sys.argv[1],w,h,t)
        browser.close()
