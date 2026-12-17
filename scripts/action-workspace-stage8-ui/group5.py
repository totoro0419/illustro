"""Stage 8 group 5: visual ruler creation, actual canvas handle dragging, immediate commits."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def check(browser,url,width,height,touch):
    p=browser.new_page(viewport={"width":width,"height":height},locale="ja-JP",has_touch=touch)
    p.set_default_timeout(15000)
    errors=[];p.on("pageerror",lambda e:errors.append(str(e)))
    l=p.locator
    try:
        p.goto(url);p.click("#ihStart")
        if not p.is_visible("#ihNewWidth"):p.click("#ihCanvasSetup > summary")
        p.click('[data-ih-preset="512x384"]');p.click("#ihNewCreate")
        p.wait_for_function("!document.querySelector('#app').inert&&!document.querySelector('#save').disabled")
        p.click("#rulers")
        panel=l('[data-tool-panel=rulers]')
        expect(panel).to_have_attribute("open","")
        presets=panel.locator("[data-ruler-preset]")
        expect(presets).to_have_count(6)
        expect(presets.locator("svg")).to_have_count(6)
        assert presets.evaluate_all("bs=>bs.map(b=>b.dataset.rulerPreset)") == ["straight","ellipse","grid","perspective","perspective2","perspective3"]
        # Check that the new presets fit inside the panel and record the actual UI.
        presets.first.scroll_into_view_if_needed()
        p.screenshot(path=f"evidence/group5-presets-{width}x{height}.png")
        kinds=["straight","ellipse","grid","perspective","perspective2","perspective3"]
        handles=l('[data-ruler-handles] circle')
        for kind,count in zip(kinds,[2,4,3,1,2,3]):
            if kind!="straight":p.click("#rulers")
            panel.locator('[data-ruler-preset="'+kind+'"]').click()
            expect(panel).not_to_have_attribute("aria-busy","true")
            expect(handles).to_have_count(count)
            expect(l("svg[data-artwork-guides=saved]")).to_have_count(1)
            expect(presets.and_(l('[aria-pressed=true]'))).to_have_count(1)
        # Drag a visible perspective handle using the actual viewport. Confirm
        # that the guide is updated before pointer-up and then saved on release.
        p.wait_for_function("!document.querySelector('#rightDock').getAnimations().some(a=>a.playState==='running')")
        origin=handles.first.bounding_box()
        assert origin,origin
        x=origin["x"]+origin["width"]/2;y=origin["y"]+origin["height"]/2
        if touch:
            touch_input=p.context.new_cdp_session(p)
            touch_input.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":x,"y":y}]})
            for i in range(1,6):
                touch_input.send("Input.dispatchTouchEvent",{"type":"touchMove","touchPoints":[{"x":x+25*i/5,"y":y+17*i/5}]})
        else:
            p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+25,y+17,steps=5)
        expect(l('svg[data-artwork-guides=preview]')).to_be_visible()
        # The handle preview is drawn on animation frames. Wait for the final
        # dispatched movement, not the previous frame before releasing.
        p.wait_for_function("""([x,y])=>{
            const h=document.querySelector('[data-ruler-handles] circle');
            if(!h)return false;const r=h.getBoundingClientRect();
            return Math.abs(r.x+r.width/2-x)<3&&Math.abs(r.y+r.height/2-y)<3;
        }""",arg=[x+25,y+17])
        moved=handles.first.bounding_box()
        assert moved and moved["x"]>origin["x"]+10,(origin,moved)
        p.screenshot(path=f"evidence/group5-drag-{width}x{height}.png")
        if touch:
            touch_input.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]});touch_input.detach()
        else:p.mouse.up()
        expect(handles).to_have_count(3)
        expect(l('svg[data-artwork-guides=saved]')).to_be_visible()
        expect(panel).not_to_have_attribute("aria-busy","true")
        p.click("#rulers")
        power=panel.locator('[data-ruler-power]')
        power.click()
        expect(handles).to_have_count(0)
        power.click()
        expect(handles).to_have_count(3)
        panel.locator('[data-ruler-preset="perspective3"]').click()
        expect(panel).not_to_have_attribute("aria-busy","true")
        p.wait_for_function("!document.querySelector('#rightDock').getAnimations().some(a=>a.playState==='running')")
        after=l('[data-ruler-handles] circle').first.bounding_box()
        assert after and abs(after["x"]+after["width"]/2-x-25)<3 and abs(after["y"]+after["height"]/2-y-17)<3,(moved,after)
        # An ordinary stroke away from handles must immediately leave adjustment.
        canvas=l("#canvas");before=canvas.get_attribute("data-revision-id")
        r=l(".surface").bounding_box();x=r["x"]+r["width"]*.5;y=r["y"]+r["height"]*.5
        p.wait_for_function("([x,y])=>!!document.elementFromPoint(x,y)?.closest('.surface')",arg=[x-15,y])
        p.mouse.move(x-15,y);p.mouse.down();p.mouse.move(x+15,y+5,steps=8)
        expect(handles.first).to_be_hidden()
        p.mouse.up()
        expect(handles.first).to_be_visible()
        expect(canvas).not_to_have_attribute("data-revision-id",before or "")
        assert not errors,errors
        print(f"PASS {width}x{height}: visual presets, {len(kinds)} saved guides, single active ruler, live drag and saved handle")
    finally:p.close()

if __name__=="__main__":
    Path("evidence").mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=["--no-sandbox"])
        for w,h,t in [(1440,900,False),(918,424,True),(393,850,True)]:
            check(browser,sys.argv[1],w,h,t)
        browser.close()

# Also run the existing selection / transform / last-stroke checks before publication.
    import group67
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=['--no-sandbox','--enable-unsafe-swiftshader'])
        for w,h in [(393,850),(1360,860)]:group67.check(browser,sys.argv[1],w,h)
        browser.close()
