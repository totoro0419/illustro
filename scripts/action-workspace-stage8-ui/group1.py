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
        expect(l(".fixed-workspace-actions > button")).to_have_count(5)
        assert l(".fixed-workspace-actions > button").evaluate_all("bs=>bs.map(b=>b.id)") == ["undo","redo","flipH","flipV","switchDrawingTool"]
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
        for id in ["flipH","flipV"]:
            expect(l("#"+id)).to_be_visible()
            p.click("#"+id)
            expect(l("#"+id)).to_have_attribute("aria-pressed","true")
            p.click("#"+id)
            expect(l("#"+id)).to_have_attribute("aria-pressed","false")
        p.click("#switchDrawingTool")
        expect(l("#erase")).to_have_attribute("aria-pressed","true")
        p.click("#switchDrawingTool")
        expect(l("#paint")).to_have_attribute("aria-pressed","true")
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
        if width>620:assert bar["x"]+bar["width"]<=history["x"]+2,(bar,history)
        else:assert bar["y"]+bar["height"]<=history["y"]+2,(bar,history)
        assert history["x"]+history["width"]<=width+1,history
        assert history["y"]+history["height"]<=height+1,history
        assert bar["height"]<=75,bar
        p.screenshot(path=f"evidence/group1-{width}x{height}.png")
        # Change all five assignments with the actual custom choice UI.
        p.click("#studioSettings")
        l("#studioCornerSettings > summary").click()
        values=["eyedropper","layer","paint","fitView","selection"]
        labels=["スポイト","レイヤー","ブラシ","全体表示","選択範囲"]
        for i,(value,label) in enumerate(zip(values,labels),1):
            sel=l("#studioCornerSlot"+str(i))
            sel.locator("xpath=following-sibling::button[1]").click()
            l(".workspace-options:popover-open [role=option]").get_by_text(label,exact=True).click()
            expect(sel).to_have_value(value)
        assert l(".fixed-workspace-actions > button").evaluate_all("bs=>bs.map(b=>b.dataset.cornerAction)")==values
        l(".fixed-workspace-actions [data-corner-action=layer]").click()
        expect(l("#layerPage")).to_be_visible()
        l("#closeLayerPage").click()
        p.reload()
        l(".fixed-workspace-actions > button").last.wait_for(state="attached")
        assert l(".fixed-workspace-actions > button").evaluate_all("bs=>bs.map(b=>b.dataset.cornerAction)")==values
        if p.is_visible("#ihStart"):
            p.click("#ihStart")
            if not p.is_visible("#ihNewWidth"):p.click("#ihCanvasSetup > summary")
            p.click('[data-ih-preset="512x384"]');p.click("#ihNewCreate")
            p.wait_for_function("!document.querySelector('#app').inert&&!document.querySelector('#save').disabled")
        p.click("#studioSettings")
        if not l("#studioCornerSettings").evaluate("e=>e.open"):l("#studioCornerSettings > summary").click()
        l("#studioCornerReset").click()
        assert l(".fixed-workspace-actions > button").evaluate_all("bs=>bs.map(b=>b.id)")==["undo","redo","flipH","flipV","switchDrawingTool"]
        assert not errors,errors
        print(f"PASS {width}x{height}: five corner actions, pen/eraser, settings, persistence, reset, layer visibility, layout")
    finally:
        p.close()

if __name__=="__main__":
    Path("evidence").mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=["--no-sandbox"])
        for w,h,t in [(1440,900,False),(1024,768,True),(393,850,True)]:
            check(browser,sys.argv[1],w,h,t)
        browser.close()
