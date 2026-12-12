"""Run with Python Playwright, Chromium and optional CHROMIUM path. No production data."""
import os,sys,json,tempfile,pathlib
from playwright.sync_api import sync_playwright
pw=sync_playwright().start()
b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-dev-shm-usage'])
errs=[]
results=[]
url=sys.argv[1] if len(sys.argv)>1 else (pathlib.Path(__file__).resolve().parent/'index.html').as_uri()
def page(w,h,t=False):
 p=b.new_page(viewport=dict(width=w,height=h),has_touch=t,accept_downloads=True,reduced_motion='reduce')
 p.set_default_timeout(3400)
 p.on('pageerror',lambda e:errs.append(str(e)))
 p.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
 p.goto(url);p.wait_for_timeout(220)
 return p
def ok(name):
 assert not errs,errs
 results.append(name); print('ok',name,flush=True)
def pixel(x,y):
 return p.evaluate('([x,y])=>[...document.querySelector("#art").getContext("2d").getImageData(x,y,1,1).data]',[x,y])
def spot(x,y):
 a=p.locator('#art').bounding_box()
 return a['x']+x*a['width']/1200,a['y']+y*a['height']/900
def stroke(*points):
 p.mouse.move(*spot(*points[0]));p.mouse.down()
 for point in points[1:]:p.mouse.move(*spot(*point),steps=5)
 p.mouse.up()
def tap(k):p.click('#'+k)
def hidden(k):return not p.locator('#'+k).is_visible()
def val(k,n):p.locator('#'+k).fill(str(n))
def key(k):p.keyboard.press(k)
p=page(1440,920)
orig=pixel(750,120)
stroke((700,120),(800,120))
assert pixel(750,120)[:3]==[242,105,65]
tap('recent');p.click('[data-color="#ffcb52"]');tap('solo');tap('apply')
assert pixel(750,120)[:3]==[255,203,82] and p.locator('.thumb').count()==6
tap('undo');assert pixel(750,120)[:3]==[242,105,65]
tap('undo');assert pixel(750,120)==orig
tap('redo');tap('erase');stroke((750,120));assert pixel(750,120)==orig
tap('undo');tap('undo');ok('stroke / change color / split / undo redo / erase')
tap('draw');tap('quickPick');stroke((850,235));assert p.locator('#draw').get_attribute('aria-pressed')=='true'
tap('referenceOpen');tap('now');p.click('#ref',position={'x':10,'y':12});tap('refClose')
assert p.locator('#hex').input_value().startswith('#');ok('temporary pick / pinned reference')
p.click('[data-color="#f26941"]')
tap('fill');sun=pixel(850,235)
stroke((850,235));assert pixel(850,235)[:3]==[242,105,65] and not hidden('reuse')
tap('tweak');p.click('[data-color="#ffcb52"]');tap('apply')
assert pixel(850,235)[:3]==[255,203,82]
tap('reuse');tap('move');stroke((850,235),(735,235))
assert pixel(735,235)[:3]==[255,203,82]
key('Escape');assert pixel(850,235)[:3]==[255,203,82]
tap('move');tap('coords');p.locator('#mx').press('ArrowLeft');key('Escape')
stroke((850,235),(740,235));tap('apply');assert pixel(740,235)[:3]==[255,203,82]
tap('undo');tap('undo');tap('undo');assert pixel(850,235)==sun
ok('tap / adjust / to selection / move preview cancel and commit / undo to original')
tap('fill');path=[(650,280),(780,280),(780,415),(650,415),(649,281)]
base=pixel(710,320);stroke(*path);assert not hidden('through')
tap('through');tap('inside');tap('cancel');assert pixel(710,320)==base
stroke(*path);tap('apply');assert pixel(710,320)[:3]==[255,203,82]
tap('undo');ok('loop / reinterpret / cancel / apply')
tap('file');tap('new');tap('proceed')
tap('shape');p.select_option('#shapeType',label='四角')
for x in (240,420):stroke((x,215),(x+140,350))
tap('fill');p.click('[data-color="#2387ad"]');stroke((290,280),(505,280))
assert not hidden('exclude');tap('exclude');tap('apply');assert pixel(400,280)[:3]==[255,255,255]
assert pixel(290,280)[:3]==pixel(505,280)[:3]==[35,135,173]
tap('undo');assert pixel(290,280)==pixel(505,280)==[255,255,255,255]
ok('blank / two shapes / continuous fill / one undo')
tap('draw');stroke((110,120),(360,120));tap('area');stroke((90,90),(245,145));assert not hidden('solid')
tap('solid');assert pixel(98,97)[:3]==[35,135,173]
tap('undo');tap('undo')
stroke((90,90),(245,145),(92,96),(90,90));tap('solid');assert pixel(98,100)[:3]!=[35,135,173]
tap('undo');tap('undo');ok('automatic rectangular sweep / narrow closed lasso retains its shape')
tap('square');stroke((90,90),(245,145));tap('solid');tap('copy');tap('tone')
p.locator('#bright').press('Home');assert pixel(147,120)[:3]==[0,0,0]
tap('compare');assert pixel(147,120)[:3]!=[0,0,0]
tap('compare');tap('apply');tap('clear');ok('select / paint / separate / tone compare')
tap('more');val('lname','長い名前のレイヤー'*4);tap('rename')
aid=p.locator('.selected .icon').last;aid.click()
old=pixel(456,456);tap('draw');stroke((456,456));assert pixel(456,456)==old;aid.click()
tap('shadow');tap('createDark');assert p.locator('#blend').input_value()=='multiply'
tap('undo');tap('timeline');key('Escape')
ok('layer lock / add shadow / undo / history')
with tempfile.TemporaryDirectory() as tmp:
 with p.expect_download() as ev:tap('export')
 assert ev.value.path().read_bytes()[:8]==b'\x89PNG\r\n\x1a\n'
 tap('file')
 with p.expect_download() as ev:tap('project')
 f=tmp+'/work.json';ev.value.save_as(f)
 saved=p.evaluate('document.getElementById("art").toDataURL()')
 tap('file');tap('again');tap('proceed');tap('file')
 p.locator('#openProject').set_input_files(dict(name='invalid.json',mimeType='application/json',buffer=b'{}'))
 p.locator('#fileError').get_by_text('試作用のファイル',exact=False).wait_for()
 p.locator('#openProject').set_input_files(f);tap('read')
 assert saved==p.evaluate('document.getElementById("art").toDataURL()')
ok('PNG signature / reject invalid file / layered save and reload pixel equality')
p.focus('#settings');key('Enter');key('Tab');key('Escape');assert p.evaluate('document.activeElement.id')=='settings'
p.focus('#art');key('ArrowRight');key('Enter');key('Control+z');key('f');assert p.locator('#fill').get_attribute('aria-pressed')=='true'
ok('dialog focus / keyboard')
p.close()
p=page(390,844,True)
p.tap('#miniColor');p.tap('[data-color="#2387ad"]');p.touchscreen.tap(*spot(501,201));assert pixel(501,201)[:3]==[35,135,173]
p.tap('#undo');p.tap('#miniLayers');p.locator('.lname').filter(has_text='猫').tap();assert '猫' in p.locator('#target').inner_text()
ok('touch draw / undo / layers')
cdp=p.context.new_cdp_session(p)
x,y=spot(510,425)
for k in ['mousePressed','mouseMoved','mouseReleased']:
 cdp.send('Input.dispatchMouseEvent',dict(type=k,x=x,y=y,button='left',buttons=1 if k!='mouseReleased' else 0,pointerType='pen',force=.58))
assert pixel(510,425)[:3]==[35,135,173]
ok('emulated pen input')
p.tap('#undo')
base=pixel(510,425)
for k,pts in [('touchStart',[(x,y)]),('touchStart',[(x,y),(x+45,y+12)]),('touchMove',[(x,y),(x+80,y+23)]),('touchEnd',[])]:
 cdp.send('Input.dispatchTouchEvent',dict(type=k,touchPoints=[dict(x=X,y=Y,id=i) for i,(X,Y) in enumerate(pts)]))
assert base==pixel(510,425)
ok('second finger navigation rolls back ink')
p.tap('#scale')
issues=[]
for w,h in [(320,640),(360,740),(390,844),(430,932),(560,320),(667,375),(768,1024),(844,390),(850,700),(1001,630),(1024,768),(1192,800),(1366,768),(1920,1080)]:
 p.set_viewport_size(dict(width=w,height=h));p.wait_for_timeout(60)
 for t in ('draw','area','fill','shape'):
  tap(t)
  bad=p.evaluate("""()=>['header','nav','#strip','#dock','#colors','#alpha','body'].filter(q=>{const e=document.querySelector(q);return e.scrollWidth>e.clientWidth+2})""")
  if bad:issues.append([w,t,bad])
print('layout',issues,flush=True)
assert not issues,issues
ok('14 viewport sizes x 4 action states / horizontal overflow')
p.close();b.close()
print(json.dumps(dict(checks=results,errors=errs),ensure_ascii=False))
