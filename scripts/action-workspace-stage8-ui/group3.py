"""Stage 8 group 3: directional swipes, panel dragging, snapping, flat settings."""
import sys,re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def check(browser,url,width,height,touch):
    p=browser.new_page(viewport={"width":width,"height":height},locale="ja-JP",has_touch=touch)
    p.set_default_timeout(12000)
    errors=[];p.on("pageerror",lambda e:errors.append(str(e)))
    l=p.locator
    def drag_at(x,y,dx,dy,mid=None):
        if touch:
            c=p.context.new_cdp_session(p)
            def ev(t,x,y):c.send("Input.dispatchTouchEvent",{"type":t,"touchPoints":[] if t=="touchEnd" else [{"x":x,"y":y}]})
            ev("touchStart",x,y)
            for i in range(1,9):
                ev("touchMove",x+dx*i/8,y+dy*i/8)
                if mid and i==4:
                    p.evaluate("() => new Promise(requestAnimationFrame)")
                    mid()
            ev("touchEnd",x+dx,y+dy);c.detach()
        else:
            p.mouse.move(x,y);p.mouse.down()
            p.mouse.move(x+dx/2,y+dy/2,steps=4)
            if mid:mid()
            p.mouse.move(x+dx,y+dy,steps=4);p.mouse.up()
    try:
        p.goto(url);p.click("#ihNavSettings")
        expect(l("#studioCornerSettings h3")).to_be_visible()
        expect(l("#shortcutCommand").locator("xpath=following-sibling::button[1]")).to_be_visible()
        assert l("#studioCornerSettings").evaluate("e=>e.tagName==='SECTION'&&getComputedStyle(e).borderTopWidth==='0px'")
        p.screenshot(path=f"evidence/group3-settings-{width}x{height}.png")
        p.click("#ihNavHome");p.click("#ihStart")
        if not p.is_visible("#ihNewWidth"):p.click("#ihCanvasSetup > summary")
        p.click('[data-ih-preset="512x384"]');p.click("#ihNewCreate")
        p.wait_for_function("!document.querySelector('#app').inert&&!document.querySelector('#save').disabled")
        p.click("#studioColor");expect(l("#colorScreen")).to_be_visible()
        l(".color-mode-switch").scroll_into_view_if_needed()
        tab=l(".color-mode-switch").bounding_box()
        def preview():
            p.wait_for_function("!!document.querySelector('#colorScreen').style.transform && document.querySelector('#colorScreen').style.transform!=='translateX(0px)'",timeout=1500)
            assert l("#colorPaletteScreen").evaluate("e=>e.inert && e.hasAttribute('data-swipe-preview')")
        drag_at(tab["x"]+tab["width"]*.75,tab["y"]+tab["height"]/2,-tab["width"]*.5,0,preview)
        expect(l("#colorShowPalette")).to_have_attribute("aria-selected","true")
        p.wait_for_function("!document.querySelector('.color-swipe-stage').classList.contains('swiping')")
        tab=l(".color-mode-switch").bounding_box()
        drag_at(tab["x"]+tab["width"]*.25,tab["y"]+tab["height"]/2,tab["width"]*.5,0)
        expect(l("#colorShowColor")).to_have_attribute("aria-selected","true")
        models=l(".color-models");models.scroll_into_view_if_needed()
        tab=models.bounding_box()
        drag_at(tab["x"]+tab["width"]*.75,tab["y"]+tab["height"]/2,-tab["width"]*.5,0)
        expect(l("#colorModelRGB")).to_have_attribute("aria-selected","true")
        expect(l("#colorNumber0")).to_have_attribute("max","255")
        p.wait_for_function("!document.querySelector('.color-model-swipe-stage').classList.contains('swiping')")
        tab=models.bounding_box()
        drag_at(tab["x"]+tab["width"]*.75,tab["y"]+tab["height"]/2,-tab["width"]*.5,0)
        expect(l("#colorModelHSL")).to_have_attribute("aria-selected","true")
        # Panel heading drag and menu alternate; keep real contents and rail.
        box=l("#colorBoxBody").locator("xpath=ancestor::*[contains(@class,'workspace-box')][1]")
        heading=box.locator(".box-name");heading.scroll_into_view_if_needed()
        b=heading.bounding_box()
        drag_at(b["x"]+min(12,b["width"]/2),b["y"]+b["height"]/2,-min(180,max(45,width*.23)),12)
        expect(box).to_have_class(re.compile("c04-panel-float"),timeout=5000)
        rail=l(".rail").bounding_box();r=box.bounding_box()
        assert r["x"]>=rail["x"]+rail["width"]-1,(rail,r)
        p.screenshot(path=f"evidence/group3-float-{width}x{height}.png")
        handle=box.locator(".c04-float-handle");b=handle.bounding_box()
        drag_at(b["x"]+b["width"]/2,b["y"]+b["height"]/2,-min(100,b["x"]-rail["width"]-4),0)
        storage=p.evaluate("JSON.parse(localStorage.getItem('illustro.c04.floating-panels.v1'))")
        assert len(storage)>=1,storage
        box.locator(".c04-float-return").click()
        assert not box.evaluate("e=>e.classList.contains('c04-panel-float')")
        expect(l(".rail")).to_be_visible()
        assert not errors,errors
        print(f"PASS {width}x{height}: flat settings, color/palette and RGB/HSL directional swipe, header detach, move and restore")
    finally:p.close()

if __name__=="__main__":
    Path("evidence").mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=["--no-sandbox"])
        for w,h,t in [(1440,900,False),(918,424,True),(393,850,True)]:
            check(browser,sys.argv[1],w,h,t)
        browser.close()
