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
        nav=l("#rightDock .workspace-tabs");scroll=nav.locator(".workspace-tab-scroll")
        pinned=nav.locator(".workspace-paint-tabs")
        assert pinned.locator("button").count()==3
        assert not l("#workspacePanel").count()
        assert not l("#studioExpand").count()
        assert not l("#close").is_visible()
        positions=pinned.locator("button").evaluate_all("es=>es.map(e=>e.getBoundingClientRect().top)")
        scroll.evaluate("e=>e.scrollTop=e.scrollHeight")
        assert positions==pinned.locator("button").evaluate_all("es=>es.map(e=>e.getBoundingClientRect().top)")
        assert pinned.evaluate("e=>e.getBoundingClientRect().bottom<=e.parentElement.getBoundingClientRect().bottom+1")
        p.click("#studioDismiss")
        p.wait_for_function("!document.querySelector('#rightDock').classList.contains('open')")
        p.click("#studioColor")
        expect(l("#colorScreen")).to_be_visible()
        scroll.evaluate("e=>e.scrollTop=0")
        # All non-layer panels stay in one list; shortcuts really scroll it.
        assert l("#boxStack > .workspace-box:not([hidden])").count()>=10
        p.click("#workspaceReference")
        expect(l("#rightDock")).to_have_attribute("data-panel","referenceBox")
        assert l("#boxStack").evaluate("e=>e.scrollTop>0")
        assert l("#boxStack > .workspace-box:not([hidden])").count()>=10
        assert l("#referenceBoxBody").evaluate("e=>{const s=e.closest('.workspace-box').getBoundingClientRect(),r=document.querySelector('#boxStack').getBoundingClientRect();return s.top>=r.top-5&&s.top<r.bottom}")
        p.click("#studioColor")
        p.click("#workspaceLayers");expect(l("#layerPage")).to_be_visible()
        p.click("#workspaceEffects");expect(l("#layerPage")).to_be_hidden()
        expect(l("#effectsBoxBody")).to_be_visible()
        p.click("#studioColor")
        # Reordering uses the actual existing order setting, not a visual copy.
        grip=l("#colorBoxBody").locator("xpath=ancestor::*[contains(@class,'workspace-box')][1]").locator(".box-more")
        grip.click()
        l("#colorBoxMoreMenu .c04-move-action").get_by_text("末尾へ移動",exact=True).click()
        assert l("#boxStack > .workspace-box").last.get_attribute("data-box-id")=="right.color"
        assert p.evaluate("JSON.parse(localStorage.getItem('illustro.c04.workspace.box-order')).at(-1)")== "right.color"
        p.click("#studioColor");grip.click()
        l("#colorBoxMoreMenu .c04-move-action").get_by_text("先頭へ移動",exact=True).click()
        p.click("#studioColor")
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
        p.wait_for_function("!document.querySelector('.color-swipe-stage').classList.contains('swiping')")
        models=l(".color-models");models.scroll_into_view_if_needed()
        p.evaluate("() => new Promise(requestAnimationFrame)")
        tab=models.bounding_box()
        assert p.evaluate("([x,y])=>!!document.elementFromPoint(x,y)?.closest('.color-models')",[tab["x"]+tab["width"]*.75,tab["y"]+tab["height"]/2]),(tab,p.evaluate("document.querySelector('#boxStack').scrollTop"))
        drag_at(tab["x"]+tab["width"]*.75,tab["y"]+tab["height"]/2,-tab["width"]*.5,0)
        expect(l("#colorModelRGB")).to_have_attribute("aria-selected","true")
        expect(l("#colorNumber0")).to_have_attribute("max","255")
        p.wait_for_function("!document.querySelector('.color-model-swipe-stage').classList.contains('swiping')")
        tab=models.bounding_box()
        drag_at(tab["x"]+tab["width"]*.75,tab["y"]+tab["height"]/2,-tab["width"]*.5,0)
        expect(l("#colorModelHSL")).to_have_attribute("aria-selected","true")
        # Same centered three-dot control: short press opens the old menu,
        # drag detaches, magnetic attraction moves and reconnects the panel.
        box=l("#colorBoxBody").locator("xpath=ancestor::*[contains(@class,'workspace-box')][1]")
        grip=box.locator(".box-more");grip.scroll_into_view_if_needed()
        g=grip.bounding_box();r=box.bounding_box()
        assert abs(g["x"]+g["width"]/2-r["x"]-r["width"]/2)<=3,(g,r)
        menu=box.locator(".box-more-menu")
        if touch:grip.tap()
        else:grip.click()
        expect(menu).to_be_visible()
        expect(box).not_to_have_class(re.compile("c04-panel-float"))
        if touch:grip.tap()
        else:grip.click()
        expect(menu).to_be_hidden()
        g=grip.bounding_box();origin_x=g["x"]+g["width"]/2;origin_y=g["y"]+g["height"]/2
        dx=-min(180,max(75,width*.23))
        def follows_at(x,y):
            p.wait_for_function("""([x,y])=>{const e=document.querySelector('.c04-panel-moving .box-more');if(!e)return false;const r=e.getBoundingClientRect();return Math.abs(r.left+r.width/2-x)<4&&Math.abs(r.top+r.height/2-y)<4;}""",arg=[x,y],timeout=1500)
        drag_at(origin_x,origin_y,dx,12,lambda:follows_at(origin_x+dx/2,origin_y+6))
        expect(box).to_have_class(re.compile("c04-panel-float"),timeout=5000)
        marker=l('#boxStack > [data-placeholder-for="right.color"]')
        expect(marker).to_have_count(1)
        expect(marker).to_be_hidden()
        assert marker.text_content()==''
        assert marker.locator('button').count()==0
        expect(menu).to_be_hidden()
        rail=l(".rail").bounding_box();r=box.bounding_box()
        assert r["x"]>=rail["x"]+rail["width"]-1,(rail,r)
        # Aim *inside* the available area 18px from the edge; exact snapping
        # is distinct from clamping an out-of-bounds position.
        def move_left(target,mid=None):
            g=grip.bounding_box();r=box.bounding_box()
            drag_at(g["x"]+g["width"]/2,g["y"]+g["height"]/2,target-r["x"],0,mid)
        edge=p.evaluate("document.querySelector('#canvasArea').getBoundingClientRect().left+8")
        # For a narrow viewport the box might already be near the edge.
        if width>=900:
            move_left(edge+90)
        move_left(edge+18)
        r=box.bounding_box()
        assert abs(r["x"]-edge)<=2,(edge,r)
        # Cross the left placement limit mid-drag. It must follow the grip
        # beyond the allowed settled rectangle and clamp only on release.
        g=grip.bounding_box();gx=g['x']+g['width']/2;gy=g['y']+g['height']/2
        drag_at(gx,gy,-70,0,lambda:follows_at(gx-35,gy))
        assert abs(box.bounding_box()['x']-edge)<=2
        p.screenshot(path=f"evidence/group3-float-{width}x{height}.png")
        storage=p.evaluate("JSON.parse(localStorage.getItem('illustro.c04.floating-panels.v1'))")
        assert len(storage)>=1,storage
        if width>=1200:
            # Test real peer-to-peer attachment without overlap or a gap.
            p.click("#studioBrush")
            brush=l("#brushBoxBody").locator("xpath=ancestor::*[contains(@class,'workspace-box')][1]")
            bg=brush.locator(".box-more");bg.scroll_into_view_if_needed()
            bg.click();brush.locator(".c04-float-menu").click()
            expect(brush).to_have_class(re.compile("c04-panel-float"))
            r=box.bounding_box();br=brush.bounding_box();g=bg.bounding_box()
            target_x=r["x"]+r["width"]+18
            target_y=r["y"]
            drag_at(g["x"]+g["width"]/2,g["y"]+g["height"]/2,target_x-br["x"],target_y-br["y"])
            br=brush.bounding_box()
            assert abs(br["x"]-r["x"]-r["width"])<=2,(r,br)
            # Return via menu while the right dock is closed: must not reopen.
            p.click("#studioLayerTarget")
            expect(l("#layerPage")).to_be_visible()
            bg.click();brush.locator(".c04-float-menu").click()
            expect(brush).not_to_have_class(re.compile("c04-panel-float"))
            expect(l("#layerPage")).to_be_visible()
            p.click("#studioColor")
        # Drag the grip toward the old dock; reconnect on release, not a menu action.
        g=grip.bounding_box();x=g["x"]+g["width"]/2;y=g["y"]+g["height"]/2
        # During the return drag the actual grip must cross the former
        # canvas/dock boundary with the pointer, not stop at a clamped edge.
        drag_at(x,y,origin_x-x,origin_y-y,lambda:follows_at((x+origin_x)/2,(y+origin_y)/2))
        expect(box).not_to_have_class(re.compile("c04-panel-float"),timeout=5000)
        expect(box).to_be_visible()
        expect(menu).to_be_hidden()
        expect(l(".c04-magnet-guide")).to_be_hidden()
        expect(l(".rail")).to_be_visible()
        assert not errors,errors
        print(f"PASS {width}x{height}: flat settings, color/palette and RGB/HSL directional swipe, centered grip, short-press menu, edge/peer snap and drag reconnect")
    finally:p.close()

if __name__=="__main__":
    Path("evidence").mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=["--no-sandbox"])
        for w,h,t in [(1440,900,False),(918,424,True),(393,850,True)]:
            check(browser,sys.argv[1],w,h,t)
        browser.close()
