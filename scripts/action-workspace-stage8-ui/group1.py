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
        p.click("#ihNavSettings")
        expect(l("#ihLanguageSettings")).to_be_visible()
        expect(l("#ihCornerSettings #studioCornerSettings")).to_be_visible()
        expect(l("#ihShortcutSettings .c04-shortcut-settings")).to_be_visible()
        assert l("#workspaceBoxBody #studioCornerSettings,#workspaceBoxBody .c04-shortcut-settings").count()==0
        p.click("#ihNavHome")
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
        # Only one permanent header, and both former bottom buttons are gone.
        expect(l("#studioActions")).to_have_count(0)
        expect(l(".drawing-controls #studioDetail,.drawing-controls #viewActionsOpen")).to_have_count(0)
        expect(l(".topbar #viewActionsOpen")).to_be_visible()
        expect(l(".topbar #studioColor")).to_be_visible()
        expect(l(".topbar #studioPanels")).to_be_visible()
        expect(l(".topbar #commandSearchOpen")).to_be_visible()
        expect(l(".topbar #studioLayerTarget")).to_be_visible()
        assert l(".topbar").bounding_box()["height"]<=56
        for id in ["studioLayerTarget","studioColor","viewActionsOpen","studioPanels","commandSearchOpen","studioSettings"]:
            r=l("#"+id).bounding_box()
            assert r and r["x"]>=0 and r["x"]+r["width"]<=width+1,(id,r)
        p.click("#viewActionsOpen")
        expect(l("#viewActions")).to_be_visible()
        expect(l("#fitView")).to_be_visible()
        expect(l("#c04FocusToggle")).to_be_visible()
        p.click("#fitView")
        p.keyboard.press("Escape")
        p.click("#fileActionsOpen")
        expect(l("#exportImage")).to_be_visible()
        p.keyboard.press("Escape")
        p.click("#studioPanels")
        expect(l("#workspacePanelList")).to_be_visible()
        l("#workspacePanelTitle").get_by_role("button",name="参考資料",exact=True).click()
        expect(l("#rightDock")).to_have_attribute("data-panel","referenceBox")
        expect(l("#studioPick")).to_be_visible()
        p.click("#paint")
        # Re-tapping a selected brush must open the brush settings, not reselect.
        p.click("#paint")
        expect(l("#rightDock")).to_have_attribute("data-panel","brushBox")
        for tool in ["paint","smartFill","selection","shapes","studioEffects"]:
            p.click("#"+tool)
            expect(l("#layerPage")).to_be_hidden()
            expect(l(".rail")).to_be_visible()
        p.click("#studioLayerTarget")
        expect(l("#layerPage")).to_be_visible()
        expect(l("#layerPageList .layer-entry").first).to_be_visible()
        def aligned():
            return p.evaluate("""() => {
                const dock=document.querySelector('#rightDock').getBoundingClientRect();
                const strip=document.querySelector('.fixed-workspace-actions').getBoundingClientRect();
                const buttons=[...document.querySelectorAll('.fixed-workspace-actions > button')].map(b=>b.getBoundingClientRect().width);
                return {width:dock.width,strip:strip.width,buttons};
            }""")
        p.wait_for_function("""() => Math.abs(document.querySelector('#rightDock').getBoundingClientRect().width-document.querySelector('.fixed-workspace-actions').getBoundingClientRect().width)<=2""")
        g=aligned()
        assert abs(g["width"]-g["strip"])<=2 and max(g["buttons"])-min(g["buttons"])<=1,g
        if width>=1200:
            # Real drag of the width control, not a manually assigned CSS value.
            sep=l("#splitter").bounding_box()
            if sep and sep["width"]>0:
                x=sep["x"]+sep["width"]/2;y=sep["y"]+sep["height"]/2
                p.mouse.move(x,y);p.mouse.down();p.mouse.move(x-45,y,steps=8);p.mouse.up()
                p.wait_for_function("""() => Math.abs(document.querySelector('#rightDock').getBoundingClientRect().width-document.querySelector('.fixed-workspace-actions').getBoundingClientRect().width)<=2""")
                g2=aligned()
                assert g2["width"]>g["width"]+10,(g,g2)
        p.click("#closeLayerPage")
        expect(l("#layerPage")).to_be_hidden()
        p.click("#paint")
        if touch:
            p.wait_for_function("!document.querySelector('#rightDock').getAnimations().some(a=>a.playState==='running')")
            if p.is_visible("#studioDismiss"):
                p.click("#studioDismiss")
                p.wait_for_function("!document.querySelector('#rightDock').getAnimations().some(a=>a.playState==='running')")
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
        p.click("#paint")
        if width<1100:
            p.wait_for_function("!document.querySelector('#rightDock').getAnimations().some(a=>a.playState==='running')")
            if p.is_visible("#studioDismiss"):
                p.click("#studioDismiss")
                p.wait_for_function("!document.querySelector('#rightDock').getAnimations().some(a=>a.playState==='running')")
        canvas=l("#canvas")
        before=canvas.get_attribute("data-revision-id")
        # Ensure the closing right sheet has released the canvas hit target.
        p.wait_for_function("""() => {
            const surface=document.querySelector('.surface'),r=surface.getBoundingClientRect();
            const target=document.elementFromPoint(r.x+r.width*.5,r.y+r.height*.5);
            return !!target&&surface.contains(target);
        }""")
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
        expect(l('[data-ih-screen=settings]')).to_be_visible()
        expect(l("#ihLanguageSettings")).to_be_visible()
        expect(l("#studioCornerSettings h3")).to_be_visible()
        values=["eyedropper","layer","paint","fitView","selection"]
        labels=["スポイト","レイヤー","ブラシ","全体表示","選択範囲"]
        for i,(value,label) in enumerate(zip(values,labels),1):
            sel=l("#studioCornerSlot"+str(i))
            sel.locator("xpath=following-sibling::button[1]").click()
            l(".workspace-options:popover-open [role=option]").get_by_text(label,exact=True).click()
            expect(sel).to_have_value(value)
        assert l(".fixed-workspace-actions > button").evaluate_all("bs=>bs.map(b=>b.dataset.cornerAction)")==values
        # Register a simulated keyboard-style left-hand device key on the same global page.
        expect(l("#ihShortcutSettings .c04-shortcut-settings h3")).to_be_visible()
        command=l("#shortcutCommand")
        command.locator("xpath=following-sibling::button[1]").click()
        label=command.locator("option[value=flipH]").evaluate("e=>e.label")
        l(".workspace-options:popover-open [role=option]").get_by_text(label,exact=True).click()
        p.click("#shortcutCapture")
        p.keyboard.press("F8")
        expect(l("#ihShortcutSettings .c04-shortcut-list")).to_contain_text("F8")
        p.screenshot(path=f"evidence/settings-{width}x{height}.png")
        p.click("#ihSettingsEditor")
        expect(l("#app")).not_to_have_attribute("inert","")
        p.keyboard.press("F8")
        expect(l("#flipH")).to_have_attribute("aria-pressed","true")
        p.keyboard.press("F8")
        expect(l("#flipH")).to_have_attribute("aria-pressed","false")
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
        expect(l('[data-ih-screen=settings]')).to_be_visible()
        expect(l("#ihShortcutSettings .c04-shortcut-settings h3")).to_be_visible()
        expect(l("#ihShortcutSettings .c04-shortcut-list")).to_contain_text("F8")
        assert l("#studioCornerSettings").evaluate("e=>e.tagName==='SECTION'")
        l("#studioCornerReset").click()
        assert l(".fixed-workspace-actions > button").evaluate_all("bs=>bs.map(b=>b.id)")==["undo","redo","flipH","flipV","switchDrawingTool"]
        assert not errors,errors
        print(f"PASS {width}x{height}: single header, view menu, panel list, tool detail, aligned five slots, corner settings and history")
    finally:
        p.close()

if __name__=="__main__":
    Path("evidence").mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=["--no-sandbox"])
        for w,h,t in [(1440,900,False),(1024,768,True),(393,850,True)]:
            check(browser,sys.argv[1],w,h,t)
        browser.close()
