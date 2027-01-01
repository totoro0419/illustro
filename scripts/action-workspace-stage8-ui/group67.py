"""Interaction checks for the Stage 8 editor. Run against the isolated preview."""
import os,sys
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

def check(browser,url,width,height):
    p=browser.new_page(viewport=dict(width=width,height=height),has_touch=True,locale="ja-JP")
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.set_default_timeout(12000)
    wait=p.wait_for_timeout
    l=p.locator
    mouse=p.mouse
    cdp=p.context.new_cdp_session(p)
    def touch(kind,*points):
        cdp.send('Input.dispatchTouchEvent',dict(type='touch'+kind,touchPoints=[
            dict(x=x,y=y,id=i+1) for i,(x,y) in enumerate(points)]))
    def tap(*points):
        for i in range(len(points)):touch('Start',*points[:i+1])
        touch('End')
    def rev():return l('[data-revision-id]').first.get_attribute('data-revision-id')
    def changed(prior):
        expect(l('[data-revision-id]').first).not_to_have_attribute('data-revision-id',prior)
        wait(350)
    def cmd(name):p.click('#studioSelection [data-command="'+name+'"]')
    def handles():
        return l('[data-canvas-handles] circle').evaluate_all('cs=>cs.map(c=>{const r=c.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})')
    def select(x,y,w,h):
        mouse.move(x,y);mouse.down();mouse.move(x+w,y+h,steps=6);wait(200)
        expect(l('.c06-mask-preview')).to_be_visible()
        mouse.up();wait(320)
    try:
        p.goto(url);p.click('#ihStart')
        if not p.is_visible('#ihNewWidth'):p.click('#ihCanvasSetup > summary')
        p.click('[data-ih-preset="512x384"]');p.click('#ihNewCreate')
        p.wait_for_function("!document.querySelector('#app').inert&&!document.querySelector('#save').disabled")
        wait(450)
        if width<600:
            p.click('#selection');wait(500)
            expect(l('#selectionOperations [data-mode]')).to_have_count(5)
            for mode in ['replace','add','subtract','intersect','xor']:
                button=l('#selectionOperations [data-mode='+mode+']')
                button.click();expect(button).to_have_attribute('aria-pressed','true')
            p.screenshot(path='evidence/selection-phone.png')
            assert not errors,errors
            print('PASS phone operation bar')
            return
        initial=rev()
        def pen(kind,x,y):
            cdp.send('Input.dispatchMouseEvent',dict(type='mouse'+kind,pointerType='pen',x=x,y=y,
                button='left',buttons=0 if kind=='Released' else 1,force=.6))
        pen('Pressed',450,330)
        touch('Start',(680,560));touch('Move',(770,615));touch('End')
        for i in range(1,9):pen('Moved',450+i*10,330+i*7)
        pen('Released',530,386);changed(initial)
        stroke=rev()
        expect(l('#studioStroke')).to_be_visible()
        p.click('#studioColor');wait(300);p.click('#colorOrbitPlane');wait(250)
        expect(l('#studioStroke')).to_be_visible()
        assert rev()==stroke
        p.click('#studioStroke')
        expect(l('#strokePage')).to_be_visible()
        expect(l('#strokePage .stroke-sv-plane')).to_be_visible()
        expect(l('#strokePage [data-stroke-hue]')).to_be_visible()
        expect(l('#strokePage [data-stroke-hex]')).to_be_visible()
        expect(l('#strokePage [data-edit=style]')).to_be_visible()
        expect(l('#boxStack>.workspace-box:visible')).to_have_count(1)
        p.click('#undo');changed(stroke);expect(l('#studioStroke')).to_be_hidden()
        p.click('#redo');changed(initial);expect(l('#studioStroke')).to_be_visible()
        print('PASS pen, touch rejection, panel and stroke history')
        p.click('#selection');wait(400)
        touch('Start',(370,280));touch('Move',(400,300));touch('End');wait(250)
        expect(l('.c06-mask-preview')).to_be_hidden()
        for mode in ['replace','add','subtract','intersect','xor']:
            l('#selectionOperations [data-mode='+mode+']').click()
            select(370,250,260,230) if mode=='replace' else select(480,310,200,210)
            if mode!='replace':cmd('undoSelection');wait(150)
        l('#selectionOperations [data-mode=replace]').click()
        cmd('clipboard');expect(l('#pasteDestination')).to_be_visible()
        cmd('duplicateSelection');changed(stroke)
        expect(l('[data-canvas-handles] circle')).to_have_count(5)
        copied=rev();h=handles()
        x,y=[(a+b)/2 for a,b in zip(h[0],h[2])]
        touch('Start',(x,y));touch('Start',(x,y),(x+145,y))
        touch('Move',(x+30,y+40),(x+210,y+87));wait(250)
        expect(l('#studioSelection [data-command=clear]')).to_be_visible()
        expect(l('#boxStack>.workspace-box:visible')).to_have_count(1)
        assert l('[data-drag-preview] canvas:last-child').evaluate("c=>c.style.transform.startsWith('matrix(')")
        assert abs(handles()[1][1]-handles()[0][1])>5
        touch('End');changed(copied)
        transformed=rev()
        expect(l('[data-canvas-handles] circle')).to_have_count(5)
        h=handles()
        touch('Start',(200,200));touch('Move',(250,260));touch('End');wait(350)
        assert rev()==transformed and h!=handles()
        tap((200,225),(400,400));changed(transformed);assert rev()==copied
        tap((200,225),(400,400),(300,400));changed(copied);assert rev()==transformed
        print('PASS five previews, duplicate, inside pair, outside pan, undo and redo taps')
        p.click('#selection');wait(400);cmd('clear');cmd('pasteSelection');changed(transformed)
        expect(l('[data-canvas-handles] circle')).to_have_count(5)
        pasted=rev()
        p.click('#selection');wait(400);cmd('clipboard');p.click('#pasteDestination')
        assert p.evaluate("localStorage.getItem('illustro.paste.destination')")=='current'
        cmd('pasteSelection');changed(pasted)
        expect(l('[data-canvas-handles] circle')).to_have_count(5)
        p.click('#selection');wait(400);select(300,220,420,370)
        current=rev();cmd('copySelection');wait(400);assert rev()==current
        cmd('cutSelection');changed(current);p.click('#undo');wait(700);assert rev()==current
        print('PASS paste without selection, both destinations, copy, cut and undo')
        p.screenshot(path='evidence/selection-desktop.png')
        p.click('#paint');wait(350)
        mouse.move(410,360);mouse.down();mouse.move(580,430,steps=8)
        expect(l('[data-selected-ink]')).to_have_count(0)  # Never use the inaccurate round-line bridge.
        mouse.up();changed(current)
        cmd('clear');expect(l('#studioSelection')).to_be_hidden()
        print('PASS dedicated pages, live transform, clipped ink and persistent clear')
        assert not errors,errors
    finally:
        if errors:print(errors)
        p.close()

if __name__=='__main__':
    Path('evidence').mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROME'),args=['--no-sandbox','--enable-unsafe-swiftshader'])
        for size in [(393,850),(1360,860)]:check(browser,sys.argv[1],*size)
        browser.close()
