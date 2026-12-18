"""Layer interaction regression, including actual pointer movement and blend samples."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def check(browser,url,width,height,touch):
    p=browser.new_page(viewport={"width":width,"height":height},locale="ja-JP",has_touch=touch)
    p.set_default_timeout(12000)
    errors=[];p.on("pageerror",lambda e:errors.append(str(e)))
    l=p.locator
    try:
        p.goto(url);p.click("#ihStart")
        if not p.is_visible("#ihNewWidth"):p.click("#ihCanvasSetup > summary")
        p.click('[data-ih-preset="512x384"]');p.click("#ihNewCreate")
        p.wait_for_function("!document.querySelector('#app').inert&&!document.querySelector('#save').disabled")
        p.click("#studioLayerTarget")
        p.click("#addLayerPage");p.click("#addLayerPage")
        rows=l("#layerPageList .layer-entry")
        expect(rows).to_have_count(3)
        ids=rows.evaluate_all("es=>es.map(e=>e.dataset.layerDrop)")
        first=rows.nth(0);second=rows.nth(1)
        # First tap selects only; second opens text input.
        second.locator("button.layer-inline-name").click()
        expect(second.locator(".layer-row")).to_have_attribute("aria-pressed","true")
        expect(second.locator("input.layer-inline-name")).to_have_count(0)
        second.locator("button.layer-inline-name").click()
        editor=second.locator("input.layer-inline-name");expect(editor).to_be_visible()
        editor.fill("テストレイヤー");editor.press("Enter")
        expect(second.locator(".layer-name")).to_have_text("テストレイヤー")
        # Enable clipping on an unselected upper layer without changing selection.
        upper=rows.nth(0).locator(".layer-row-clip")
        expect(upper).to_be_enabled();upper.click()
        expect(upper).to_have_attribute("aria-pressed","true")
        expect(rows.nth(0)).to_have_attribute("data-clip-source",ids[1])
        expect(second.locator(".layer-row")).to_have_attribute("aria-pressed","true")
        upper.click();expect(upper).to_have_attribute("aria-pressed","false")
        second.locator(".layer-inline-name").click()
        expect(second.locator("input.layer-inline-name")).to_be_visible()
        p.keyboard.press("Escape")
        expect(second.locator("input.layer-inline-name")).to_have_count(0)
        expect(l("#layerPage")).to_be_visible()
        # Select 25 real compositor samples and verify a mode changes.
        choice=l("#layerBlendChoice").locator("xpath=following-sibling::button[1]")
        choice.click()
        opts=l(".workspace-options:popover-open [role=option]")
        expect(opts).to_have_count(25)
        expect(l(".workspace-options:popover-open canvas[data-blend-sample]")).to_have_count(25)
        expect(l(".workspace-options:popover-open canvas[data-preview-art=sphere]")).to_have_count(25)
        assert p.evaluate("new Set([...document.querySelectorAll('.workspace-options:popover-open canvas')].map(c=>c.toDataURL())).size>=20")
        p.screenshot(path=f"evidence/group4-sphere-{width}x{height}.png")
        opts.get_by_text("乗算",exact=True).click()
        expect(l("#layerBlendChoice")).to_have_value("multiply")
        p.click("#layerBlendMode")
        dialog=l("dialog.layer-blend-dialog");expect(dialog).to_be_visible()
        dialog.locator('select[data-layer-blend-preview]').locator("xpath=following-sibling::button[1]").click()
        expect(l(".workspace-options:popover-open canvas[data-blend-sample]")).to_have_count(25)
        p.keyboard.press("Escape")
        expect(dialog).to_be_visible()
        dialog.get_by_role("button",name="取り消す",exact=True).click()
        # Drag from the thumbnail, not the original handle. Check ghost position
        # during the gesture and the saved layer order after the drop.
        first=rows.nth(0);second=rows.nth(1)
        first.locator(".layer-row").scroll_into_view_if_needed()
        second.locator(".layer-row").scroll_into_view_if_needed()
        a=first.locator(".layer-row").bounding_box();b=second.locator(".layer-row").bounding_box()
        x=a["x"]+a["width"]/2;y=a["y"]+a["height"]/2;dy=b["y"]+b["height"]/2-y
        def check_gap():
            expect(l(".studio-layer-ghost")).to_be_visible()
            expect(second).to_have_class(__import__("re").compile("layer-reorder-shift"))
            p.wait_for_function("""id=>{const row=document.querySelector('#layerPageList [data-layer-drop="'+id+'"]');return row&&row.getBoundingClientRect().top<Number(row.dataset.originalTop)-10}""",arg=ids[1])
        second.evaluate("e=>e.dataset.originalTop=String(e.getBoundingClientRect().top)")
        if touch:
            c=p.context.new_cdp_session(p)
            c.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":x,"y":y}]})
            for i in range(1,9):
                c.send("Input.dispatchTouchEvent",{"type":"touchMove","touchPoints":[{"x":x,"y":y+dy*i/8}]})
            check_gap()
            c.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]});c.detach()
        else:
            p.mouse.move(x,y);p.mouse.down();p.mouse.move(x,y+dy,steps=8)
            check_gap()
            p.mouse.up()
        expect(rows.nth(0)).to_have_attribute("data-layer-drop",ids[1])
        expect(rows.nth(1)).to_have_attribute("data-layer-drop",ids[0])
        expect(l(".studio-layer-ghost")).to_have_count(0)
        p.screenshot(path=f"evidence/group4-layers-{width}x{height}.png")
        assert not errors,errors
        print(f"PASS {width}x{height}: direct layer selection and rename, per-row clipping, 25 actual blend previews, row drag")
    finally:p.close()

if __name__=="__main__":
    Path("evidence").mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=["--no-sandbox"])
        for w,h,t in [(1440,900,False),(918,424,True),(393,850,True)]:
            check(browser,sys.argv[1],w,h,t)
        browser.close()
