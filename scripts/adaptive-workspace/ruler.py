"""Exercise interrupted ruler input against a running adaptive editor."""
import sys
import os
from playwright.sync_api import sync_playwright, expect


def check(browser, url, width, height, device, interruption):
    page = browser.new_page(viewport=dict(width=width, height=height), has_touch=True, locale="ja-JP")
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.set_default_timeout(12000)
    try:
        page.add_init_script('''localStorage.setItem("illustro.c04.quick.follow-pen","true");
                                localStorage.setItem("illustro.c04.quick.pen-barrel","true");''')
        page.goto(url)
        page.click("#ihStart")
        if not page.is_visible("#ihNewWidth"):
            page.click("#ihCanvasSetup > summary")
        page.click('[data-ih-preset="512x384"]')
        page.click("#ihNewCreate")
        page.wait_for_function("!document.querySelector('#app').inert && !document.querySelector('#save').disabled")
        page.locator("#rulers").evaluate("el=>el.click()")
        page.click("[data-ruler-preset=straight]")
        handle = page.locator("[data-ruler-handles] circle").first
        expect(handle).to_be_visible()
        # On phones the preset sheet closes over the handles. Visibility alone
        # does not guarantee a settled, hittable target or a committed guide.
        page.wait_for_function("""() => {
          const h=document.querySelector('[data-ruler-handles] circle');
          if(!h||document.querySelector('#undo').disabled)return false;
          const r=h.getBoundingClientRect();
          return !!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.surface');
        }""")
        handle.element_handle().wait_for_element_state("stable")
        box = handle.bounding_box()
        x, y = box["x"] + box["width"]/2, box["y"] + box["height"]/2
        cdp = page.context.new_cdp_session(page)

        def send(phase, a, b):
            if device == "touch":
                cdp.send("Input.dispatchTouchEvent", dict(type="touch"+phase,
                         touchPoints=[] if phase == "End" else [dict(x=a, y=b)]))
            else:
                event = dict(Start="mousePressed", Move="mouseMoved", End="mouseReleased")[phase]
                cdp.send("Input.dispatchMouseEvent", dict(type=event, x=a, y=b, pointerType=device,
                         button="left", buttons=0 if phase == "End" else 1))

        def revision():
            return page.locator("#canvas").get_attribute("data-revision-id")

        def changed(before):
            expect(page.locator("#canvas")).not_to_have_attribute("data-revision-id", before)

        before = revision()
        send("Start", x, y)
        send("Move", x-44, y-30)
        expect(page.locator("svg[data-artwork-guides=preview]")).to_be_visible()
        page.evaluate('name=>window.dispatchEvent(name==="pagehide"?new PageTransitionEvent(name,{persisted:true}):new Event(name))', interruption)
        expect(page.locator("svg[data-artwork-guides=saved]")).to_be_visible()
        assert abs(handle.bounding_box()["x"] - box["x"]) < 1 and revision() == before
        # Allow editing even if the original pointer-up never reaches the canvas.
        page.locator("#addLayer").evaluate("el=>el.click()")
        changed(before)
        send("End", x-44, y-30)
        before = revision()
        send("Start", x, y)
        send("Move", x-50, y-40)
        send("End", x-50, y-40)
        changed(before)
        assert abs(handle.bounding_box()["x"] - box["x"] + 50) < 2
        page.locator("#undo").evaluate("el=>el.click()")
        expect(page.locator("#canvas")).to_have_attribute("data-revision-id", before)
        expect(page.locator("#redo")).to_be_enabled()
        assert abs(handle.bounding_box()["x"] - box["x"]) < 1
        page.locator("#redo").evaluate("el=>el.click()")
        changed(before)
        expect(page.locator("#undo")).to_be_enabled()
        before = revision()
        for tool in ("eraser", "brush"):
            page.locator("#switchDrawingTool").evaluate("el=>el.click()")
            expect(page.locator("#canvas")).to_have_attribute("data-selected-tool", tool)
        send("Start", x-70, y+60)
        send("Move", x+5, y+80)
        send("End", x+5, y+80)
        changed(before)
        expect(page.locator("#save")).to_be_enabled()
        expect(page.locator("#quickControllerPanel,#quickRingToggle,#quickControllerOpen,#c04FocusQuick")).to_have_count(0)
        page.keyboard.press("Control+k")
        expect(page.locator("#commandSearchDialog")).to_be_visible()
        expect(page.locator(".c04-command-pin")).to_have_count(0)
        assert not errors, errors
        print("PASS", width, height, device, interruption)
    finally:
        page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=["--enable-unsafe-swiftshader"])
        check(browser, sys.argv[1], 1280, 800, "mouse", "blur")
        check(browser, sys.argv[1], 1024, 768, "pen", "pagehide")
        check(browser, sys.argv[1], 390, 844, "touch", "blur")
        browser.close()
