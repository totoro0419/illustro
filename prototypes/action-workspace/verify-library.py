"""Exercise the shipped trial in fresh isolated browsers. No real user's works are read."""
import os,sys,pathlib,hashlib,json
from playwright.sync_api import sync_playwright
URL=sys.argv[1] if len(sys.argv)>1 else pathlib.Path(__file__).with_name('index.html').resolve().as_uri()
pw=sync_playwright().start()
b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-dev-shm-usage'])
c=b.new_context(viewport={'width':1350,'height':870},accept_downloads=True)
errors=[]
def setup(p):
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.set_default_timeout(14000);p.goto(URL)
 p.wait_for_function("document.querySelector('#library').getAttribute('aria-busy')!=='true'")
def wait(selector):p.wait_for_selector(selector)
def click(id):p.locator('#'+id).click()
def fill(id,v):p.locator('#'+id).fill(str(v))
def close():click('close')
def check(title):
 assert not errors,errors
 print(title,flush=True)
def digest():return hashlib.sha256(p.locator('#art').evaluate('a=>a.toDataURL()').encode()).hexdigest()
def saved():p.wait_for_function("document.getElementById('saveFlag').textContent==='保護済み'")
def line(x=0):
 a=p.locator('#art').bounding_box();left=a['x']+a['width']*.3;top=a['y']+a['height']*.32+x
 p.mouse.move(left,top);p.mouse.down();p.mouse.move(left+75,top+45,steps=3);p.mouse.up()
p=c.new_page();setup(p)
click('findNav');assert p.inner_text('#hits').startswith('247')
fill('lookup','ガウス');p.locator('#results button').first.click();wait('#trySample');click('returnFind')
assert p.input_value('#lookup')=='ガウス'
close();click('worksNav');wait('.blankList');click('makeMore');fill('pw',0)
assert p.is_disabled('#goDraw')
fill('pw',640);fill('ph',480);fill('docName','朝の海');p.select_option('#unit','mm');p.select_option('#unit','px')
click('goDraw');wait('#art');assert p.locator('#art').evaluate('a=>[a.width,a.height]')==[640,480]
saved();check('catalog / empty list / dimensions / px-mm / atomic creation')
# Hold the actual encoding callback, and keep drawing after the first capture.
p.evaluate("""()=>{window.encode=HTMLCanvasElement.prototype.toBlob;window.held=[];HTMLCanvasElement.prototype.toBlob=function(fn,...args){window.held.push(()=>window.encode.call(this,fn,...args))}}""")
line();click('saveFlag');p.wait_for_function('window.held.length>0')
assert '保護中' in p.inner_text('#saveFlag')
line(70);second=digest();p.evaluate("HTMLCanvasElement.prototype.toBlob=window.encode;window.held.splice(0).forEach(fn=>fn())")
saved();click('backHome');click('restoreNav');wait('.prev:not([disabled])')
click('resume') if p.is_visible('#resume') else p.locator('.pic').first.click()
wait('#art');assert digest()==second
check('concurrent edits survive close and reopen')
# Single quota-like failure during IDB publication. Acknowledgement must not appear early.
p.evaluate("""()=>{const orig=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(stores,mode,...args){
 if(mode==='readwrite'){IDBDatabase.prototype.transaction=orig;throw new DOMException('書込テスト','QuotaExceededError')}
 return orig.call(this,stores,mode,...args)}}""")
line(125);after=digest();click('saveFlag');wait('#retryJob')
assert '失敗' in p.inner_text('#saveFlag')
click('retryJob');saved();click('backHome');click('worksNav');wait('#cards .pic img')
p.locator('#cards input').first.check();click('organize');fill('edit0','風景');fill('edit1','海, 夏');click('updateInfo')
p.wait_for_function("document.querySelector('#folder').options.length===2")
fill('findWork','海');p.select_option('#folder','風景')
p.locator('.tile .star:visible').first.click();wait('.tile .star[aria-pressed=true]')
click('stars');click('pickAll');click('duplicate')
p.wait_for_function("document.querySelectorAll('#cards .pic').length===2")
click('pickAll');click('batchOut')
with p.expect_download() as archive:click('manyStart')
from zipfile import ZipFile
with ZipFile(archive.value.path()) as bundle:
 assert len(bundle.namelist())==2 and all(bundle.read(name)[:4]==b'\x89PNG' for name in bundle.namelist())
check('two PNGs in one ZIP with intact CRCs')
click('moveTrash');wait('#clearSearch');click('trashTab');wait('#cards .pic')
click('pickAll');click('moveTrash');wait('#clearSearch');click('trashTab')
p.locator('.pic:visible').first.click();wait('#art');assert digest()==after
check('write failure / retry / tags / folder / favorite / batch copy / trash and restore')
click('file');click('fileFX');p.select_option('#fxKind','invert');wait('#fxApply:enabled')
assert p.locator('#fxKind option').count()==36
click('fxCompare');click('fxCompare');click('fxApply');p.wait_for_function("document.querySelectorAll('.thumb').length===3")
assert digest()!=after
click('undo');assert digest()==after
check('R2 filter worker / full resolution / reversible result')
click('export');p.select_option('#format','JPEG');p.select_option('#ratio','.5')
with p.expect_download() as dl:click('renderFile')
assert dl.value.path().read_bytes()[:2]==b'\xff\xd8'
with p.expect_download() as dl:click('saveWork')
file=dl.value.path();assert json.loads(file.read_text())['w']==640
click('backHome');wait('#library');click('homeNav');wait('#hub');p.locator('#nativeFile').set_input_files(dict(name='work.json',mimeType='application/json',buffer=file.read_bytes()))
wait('#art');assert digest()==after
check('scaled JPEG / trial file round trip')
click('backHome');click('restoreNav');p.locator('.prev:enabled').first.click();wait('#art');saved()
assert '復元' in p.inner_text('#title');click('backHome')
click('homeNav');click('materialsHome')
p.locator('#assetFile').set_input_files(dict(name='海の色.jpg',mimeType='image/jpeg',buffer=p.screenshot(type='jpeg',quality=40)))
wait('#assetList button');p.locator('#assetList button').first.click();fill('assetTags','空');click('assetUpdate');wait('#findAsset');fill('findAsset','空');wait('#assetList button')
close();click('resume');wait('#art');click('file');click('assets');p.locator('#assetList button').first.click();click('useRef');wait('#reference')
check('non-destructive previous revision / saved asset / reference')
# Cancellation is allowed up to the point at which the unpacked layers replace the document.
click('backHome');click('homeNav');p.evaluate("""()=>{window.origBitmap=createImageBitmap;window.createImageBitmap=(...args)=>new Promise(ok=>window.continueRead=()=>ok(window.origBitmap(...args))) }""")
p.evaluate("document.getElementById('resume').click();document.getElementById('resume').click()")
p.wait_for_function("!!window.continueRead");wait('#stopJob');click('stopJob');p.evaluate("window.createImageBitmap=window.origBitmap;window.continueRead()")
p.wait_for_function("document.querySelector('#taskLabel').textContent==='中断しました'")
assert p.is_visible('#hub');click('resume');wait('#art')
check('double activation / interrupted open / retry')
second_tab=c.new_page();setup(second_tab);second_tab.click('#resume');second_tab.wait_for_selector('#art')
line();saved()
second_tab.click('#add');second_tab.click('#saveFlag');second_tab.wait_for_selector('#rescue')
assert '別のタブ' in second_tab.inner_text('#taskLabel')
check('second tab refuses to overwrite a newer version')
for w,h,scheme in [(390,844,'light'),(320,640,'dark'),(820,1050,'dark'),(1440,920,'light'),(667,375,'dark')]:
 t=b.new_page(viewport={'width':w,'height':h},color_scheme=scheme,has_touch=True)
 setup(t)
 for selector in ('#homeNav','#worksNav','#restoreNav','#homeNav','#create'):
  t.tap(selector)
  assert t.evaluate("() => ['#landing','#mast','#body'].every(s=>document.querySelector(s).scrollWidth<=document.querySelector(s).clientWidth+2)"),(w,h,selector)
 t.close()
check('home / gallery / restore / new dialog / light and dark / 5 sizes')
b.close();pw.stop()
