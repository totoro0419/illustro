"""Scoped interactions on the isolated prototype. No production artwork or external imports."""
from pathlib import Path
import os, sys
from playwright.sync_api import sync_playwright
url=sys.argv[1] if len(sys.argv)>1 else Path(__file__).with_name("index.html").resolve().as_uri()
errors=[]
def report(name):
    assert not errors,errors
    print(name,flush=True)
def shot(name):
    if os.getenv('SHOTS'):
        p.screenshot(path=os.environ['SHOTS']+'/'+name+'.jpg',quality=87)
def click(k):p.click('#'+k)
def value(k):return p.input_value('#'+k)
def key(k):p.keyboard.press(k)
def choose(k,v):p.select_option('#'+k,v)
def ready():
    p.wait_for_selector('#stackApply:enabled')
def ink(k='art'):
    return p.locator('#'+k).evaluate('e=>e.toDataURL()')
def layout():
    bad=p.evaluate("""()=>['#body','#channels','#stackFoot','#brushView','#recipe5','#blendGrid','.split5','#side','#colors','body'].filter(s=>{const e=document.querySelector(s);return e&&e.clientWidth>0&&e.scrollWidth>e.clientWidth+2})""")
    assert not bad,bad
def start(w,h,touch=False):
    page=b.new_page(viewport={'width':w,'height':h},has_touch=touch,reduced_motion='reduce',color_scheme='dark' if touch else 'light')
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.set_default_timeout(30000)
    page.goto(url);page.click('#demo');page.wait_for_selector('#art')
    return page
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-dev-shm-usage'])
    p=start(1400,930)
    layout();shot('stage')
    old=value('hex');p.focus('#colorOrbitWheel');key('ArrowRight')
    assert value('hex')!=old
    choose('space5','RGB');p.fill('#ch1','90');key('Enter')
    assert value('hex')[3:5]=='5A'
    choose('space5','HSL');p.fill('#ch2','100');key('Enter');assert value('hex')=='#FFFFFF'
    p.fill('#hex','#4381af');key('Tab');choose('space5','HSV');assert value('hex')=='#4381AF'
    ring=p.locator('#colorOrbitWheel').bounding_box()
    x,y=ring['x']+ring['width']*.43,ring['y']+ring['height']*.73
    p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+40,y,steps=5);p.mouse.up()
    assert value('hex')!='#4381AF'
    click('memory');assert p.locator('#memoryGrid button').count()>3;key('Escape')
    report('orbit drag / keyboard / HEX RGB HSV HSL / memory')
    click('penType');assert p.locator('#penList button').count()==11
    click('pen4');click('star5');click('favOnly');assert p.locator('#penList button').count()==1
    click('pressure5 > summary');initial=ink('pad');p.focus('#out5');key('Home')
    assert ink('pad')!=initial
    click('straight5');assert ink('pad')==initial
    click('pressure5 > summary')
    click('trialSizeValue');p.fill('#body input.number','4096');key('Enter')
    assert float(value('trialSize'))==4096
    key('Escape');assert float(value('size'))==18
    click('penType');p.fill('#brushSearch','鉛筆');click('pen4');click('done')
    assert '鉛筆' in p.inner_text('#penType')
    click('erase');assert '消しゴム' in p.inner_text('#penType');click('draw');assert '鉛筆' in p.inner_text('#penType')
    click('open5');p.fill('#lookup','筆先硬さ');p.locator('#results button').first.click()
    assert '筆先硬さ' in p.inner_text('#routes5')
    click('returnFind');assert value('lookup')=='筆先硬さ';click('close')
    report('brush search / favorites / 4096 / cancel / draw-erase / settings lookup')
    click('area');click('all');click('invert');p.wait_for_selector('#all')
    click('undo');p.wait_for_selector('#invert');click('clear');click('draw')
    report('invert full selection to empty and undo')
    click('pickObject')
    a=p.locator('#art').bounding_box()
    p.mouse.click(a['x']+a['width']*510/1200,a['y']+a['height']*425/900)
    assert '猫' in p.inner_text('#hit0')
    click('blendHere');layout()
    assert p.locator('#blendGrid button').count()==25
    normal=ink('mixPic')
    for mode in ('linear-dodge','dissolve','multiply'):
        p.click('[data-mode="'+mode+'"]');p.wait_for_timeout(150)
        assert ink('mixPic')!=normal,mode
    shot('blend')
    choose('mixSpace','linear');assert p.is_disabled('#mixApply')
    choose('mixSpace','encoded');click('mixApply');assert value('blend')=='multiply'
    click('undo');assert value('blend')=='source-over'
    report('point to cat / 25 blend choices / preview / apply / undo')
    click('area');click('all');click('fx5');ready()
    assert p.is_checked('#mask5')
    p.uncheck('#mask5');p.focus('#param0');key('End');ready()
    choose('recipeKind','invert');click('stepAdd');ready()
    combined=ink('stackPreview');click('stepUp');ready()
    assert ink('stackPreview')!=combined
    click('stackCompare');assert p.is_disabled('#stackApply');click('stackCompare')
    click('stepActive');ready();click('stepActive');ready();layout();shot('fx')
    click('stackApply');p.wait_for_function("document.querySelectorAll('#list .row').length===6")
    click('fx5');ready();assert p.locator('#recipeList button').count()==2
    click('stepRemove');ready();click('stackApply')
    p.wait_for_function("document.getElementById('taskLabel').textContent.includes('効果を更新')")
    click('undo');click('fx5');ready();assert p.locator('#recipeList button').count()==2
    key('Escape');click('undo');assert p.locator('#list .row').count()==5
    report('selection mask / reordering changes pixels / compare / copy / re-edit / undo')
    p.close()
    p=start(390,844,True)
    p.tap('#miniColor');layout();old=value('hex');p.tap('#colorOrbitPlane')
    assert value('hex')!=old
    shot('phone');key('Escape');p.tap('#penType');layout();shot('phonepen')
    p.tap('#pen1');p.tap('#done');p.tap('#miniLayers');p.tap('#fx5');ready()
    for w,h in [(320,640),(390,844),(645,465),(820,1000),(1040,700)]:
        p.set_viewport_size({'width':w,'height':h});layout()
    key('Escape');click('mix5');layout()
    p.set_viewport_size({'width':320,'height':640});layout()
    report('emulated touch / dark / reduced motion / resize / panel overflow')
    b.close()
