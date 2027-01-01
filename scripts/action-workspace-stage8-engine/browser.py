"""Run against an isolated production build. Times include Chromium presentation waits."""
import os,sys,threading,psutil,time,json,math
from playwright.sync_api import sync_playwright,expect
from PIL import Image
def run(b,url,n):
 peak=[0];done=threading.Event()
 def sample():
  while not done.wait(.08):
   total=0
   for child in psutil.Process().children(recursive=True):
    try:total+=child.memory_info().rss
    except psutil.Error:pass
   peak[0]=max(total,peak[0])
 threading.Thread(target=sample,daemon=True).start()
 expect.set_options(timeout=90000)
 p=b.new_page(viewport={'width':1440,'height':900},locale='ja-JP')
 if os.getenv('VISIBILITY_PROBE'):p.add_init_script(path='scripts/unified-engine/visibility.js')
 if os.getenv('UNIFIED_PROBE'):p.add_init_script(path='scripts/unified-engine/probe.js')
 if os.getenv('PROFILE'):p.add_init_script(path=os.path.join(os.path.dirname(__file__),'profile.js'))
 if os.getenv('ROUNDTRIP'):p.add_init_script('''window.showSaveFilePicker=async()=> (await navigator.storage.getDirectory()).getFileHandle("test.illustro",{create:true})''')
 p.on('pageerror' ,lambda e:print(e,file=sys.stderr))
 p.set_default_timeout(90000)
 c=p.click;l=p.locator
 def report(key,start):
  elapsed=time.monotonic()-start
  if os.getenv('PROFILE'):
   if key in ('tap','cross','loop','undo','redo'):p.wait_for_timeout(140)
   print('API',key,json.dumps(p.evaluate('()=>{const c=costs;window.costs={};return c}')))
  print(json.dumps(dict(size=n,name=key,ms=round(elapsed*1000,1),backend=l('#canvas').get_attribute('data-backend'))),flush=True)
 def drag(pts,hold=False):
  p.mouse.move(*pts[0]);p.mouse.down()
  for pt in pts[1:]:p.mouse.move(*pt,steps=1 if hold else 12)
  if hold:
   p.wait_for_timeout(1100)
   assert p.locator('.c06-selection-preview path[d*=" a "]').count()>0
  p.mouse.up()
 def open_export(page):
  if page.locator('#studioExport').count():page.click('#studioExport')
  else:
   page.click('#fileActionsOpen')
   page.click('#exportImage')
 def png():
  open_export(p)
  with p.expect_download() as d:c('#exportRun')
  with Image.open(d.value.path()) as im:return im.convert('RGBA')
 def displayed(label,page=p):
  if not os.getenv('DISPLAY_HASH'):return
  digest=page.evaluate("""async n=>{
   const c=new OffscreenCanvas(n,n),ctx=c.getContext('2d');
   const groups=document.querySelectorAll('.illustro-document-presentation canvas');
   if(!groups.length)throw Error('No retained document');
   for(const g of groups)ctx.drawImage(g,parseInt(g.style.left),parseInt(g.style.top));
   const bytes=ctx.getImageData(0,0,n,n).data;
   return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  }""",n)
  print('display',label,digest,flush=True)
  return digest
 def history(key):
  start=time.monotonic();c('#'+key)
  expect(l('#'+key)).to_have_attribute('aria-busy','false')
  report(key,start)
 def tool(t):
  if stage8_ui:c('#studioEffects' if t=='adjust' else '#'+t)
  else:c('[data-action-id='+t+']')
 def cmd(t):c('#studioContext [data-command='+t+']')
 start=time.monotonic();p.goto(url);c('#ihStart');report('home',start)
 if not p.is_visible('#ihNewWidth'):c('#ihCanvasSetup > summary')
 for dim in ['Width','Height']:p.fill('#ihNew'+dim,str(n))
 start=time.monotonic();c('#ihNewCreate')
 p.wait_for_function("!document.querySelector('#app').inert&&!document.querySelector('#save').disabled")
 report('create',start)
 stage8_ui=bool(l('#studioEffects').count())
 c('#studioLayerTarget')
 for i in range(12):
  if os.getenv('DENSE') and i in (2,5,8,11):
   tool('paint')
   old=l('#canvas').get_attribute('data-revision-id')
   drag([(348+(j%2)*365,302+j*36+(i%4)*7) for j in range(7)])
   expect(l('#canvas')).not_to_have_attribute('data-revision-id',old)
   expect(l('#undo')).to_be_enabled()
   print('ink layer',i+1,flush=True)
   expect(l('#studioStroke')).to_be_visible()
   p.wait_for_timeout(2400);c('#studioLayerTarget')
  elif i==11 and os.getenv('MULTI'):
   tool('paint');drag([(332,300),(663,314)])
   expect(l('#studioStroke')).to_be_visible()
   p.wait_for_timeout(1200);c('#studioLayerTarget')
  for attempt in range(20):
   count=l('#layerPageList [data-layer-drop]').count()
   if count==i+2:break
   assert count==i+1, count
   c('#addLayerPage')
   if l('#layerPageList [data-layer-drop]').count()==i+2:break
   print('layer setup deferred',i+2,l('#status').text_content(),flush=True)
   p.wait_for_timeout(750)
  expect(l('#layerPageList [data-layer-drop]')).to_have_count(i+2,timeout=10000)
 tool('paint')
 # Stage 8 can resize the viewport when switching tool panels. Map the
 # original gesture into the same document coordinates after the switch.
 def document_box():return l('.illustro-document-presentation').first.bounding_box()
 if stage8_ui:p.wait_for_timeout(500)
 drawn=document_box() if stage8_ui else None
 start=time.monotonic()
 for x in (365,565):
  drag([(x,340),(x+120,340),(x+120,490),(x,490),(x,330),(x+50,340)])
  expect(l('#studioStroke')).to_be_visible()
  p.wait_for_timeout(350)
 report('twoContoursWith700msWait',start)
 p.wait_for_timeout(900)
 mode=os.getenv('MODE','all')
 if os.getenv('UNIFIED_PROBE'):
  print('ink',json.dumps(p.evaluate('penSamples')),flush=True)
  p.mouse.move(540,400)
  p.evaluate('''()=>{window.framesMs=[];let last=performance.now();function frame(t){framesMs.push(t-last);last=t;window.tick=requestAnimationFrame(frame)}window.tick=requestAnimationFrame(frame)}''')
  for delta in [-12,12]*12:p.mouse.wheel(0,delta)
  print('navigation',json.dumps(p.evaluate('()=>{cancelAnimationFrame(tick);return framesMs.slice(1)}')),flush=True)
  p.wait_for_timeout(850)
  if mode=='ink':return
 before=png() if (n<1000 or os.getenv('PIXELS')) and mode!='effects' else None
 original=displayed('original')
 def checkpoint(label,seed=False):
  if not os.getenv('CHECKPOINT_EDGE'):return
  info=p.evaluate("""async seed=>{
   const api=window.__illustroPerformance;
   const before=api.read().checkpoint;
   await api.checkpoint(seed);
   const {checkpoint,checkpointErrors}=api.read();
   return {edges:checkpoint.edgeCaptures-before.edgeCaptures,batches:checkpoint.batches-before.batches,
     tiles:checkpoint.tiles-before.tiles,errors:checkpointErrors};
  }""",seed)
  print('checkpoint',label,json.dumps(info))
  assert not info['errors']
  if not seed:assert info['edges']==1 and info['batches']==0 and info['tiles']>0
 checkpoint('seed',True)
 def fill(key,pts):
  tool('smartFill')
  expect(l('[data-tool-panel=smartFill]')).to_contain_text('タップするか')
  p.wait_for_timeout(int(os.getenv('PREP','300')))
  if drawn:
   box=document_box()
   pts=[(box['x']+(x-drawn['x'])*box['width']/drawn['width'],
         box['y']+(y-drawn['y'])*box['height']/drawn['height']) for x,y in pts]
  old=l('#canvas').get_attribute('data-revision-id')
  start=time.monotonic()
  if len(pts)==1:p.mouse.click(*pts[0])
  else:drag(pts)
  expect(l('#canvas')).not_to_have_attribute('data-revision-id',old)
  expect(l('[data-tool-panel=smartFill]')).to_have_attribute('aria-busy','false')
  report(key,start)
  checkpoint(key)
  filled=displayed(key)
  if filled:assert original!=filled
  if before:
   out=png()
   if key=='loop' and os.getenv('ROUNDTRIP'):
    p.evaluate("""()=>{
     const status=document.querySelector('#status')
     document.querySelector('#save').addEventListener('click',()=>{
      const t=performance.now()
      const observer=new MutationObserver(()=>{
       if(status.textContent.includes('保存先の内容を確認済み')){
        window.verifiedMs=performance.now()-t;observer.disconnect()
       }
      })
      observer.observe(status,{childList:true,subtree:true,characterData:true})
     },{once:true,capture:true})
    }""")
    saveStart=time.monotonic();c('#save')
    expect(l('#status')).to_contain_text('保存先の内容を確認済み')
    report('save',saveStart)
    print('verifiedMs',round(p.evaluate('window.verifiedMs'),1))
    if os.getenv('IDLE_COPY'):
     # Keep this page's revision fixed. Use a different OPFS file per save.
     p.wait_for_timeout(3500)
     for attempt in range(3):
      result=p.evaluate("""async i=>{
       window.showSaveFilePicker=async()=> (await navigator.storage.getDirectory()).getFileHandle('idle'+i+'.illustro',{create:true})
       const status=document.querySelector('#status')
       const t=performance.now()
       return await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Save timeout')),30000)
        const observer=new MutationObserver(()=>{
         if(status.textContent.includes('保存先の内容を確認済み')){
          observer.disconnect();clearTimeout(timer);resolve(performance.now()-t)
         }
        })
        observer.observe(status,{childList:true,subtree:true,characterData:true})
        document.querySelector('#saveCopy').click()
       })
      }""",attempt)
      print('idleCopyMs',round(result,1))
      p.wait_for_timeout(600)
     return
    c('#home');c('#ihNavWorks');c('.ih-work-preview')
    p.wait_for_function("!document.querySelector('#app').inert&&!document.querySelector('#save').disabled")
    assert png().tobytes()==out.tobytes()
    print('saved, library reopened, pixel match')
    import base64
    saved=p.evaluate("""async()=>{
     const file=await (await showSaveFilePicker()).getFile()
     return await new Promise((resolve,reject)=>{
      const reader=new FileReader()
      reader.onload=()=>resolve(reader.result.split(',')[1])
      reader.onerror=reject
      reader.readAsDataURL(file)
     })
    }""")
    restored=b.new_page(viewport={'width':1440,'height':900},locale='ja-JP')
    try:
     restored.goto(os.getenv('COMPAT_URL',url));restored.click('#ihStart');restored.keyboard.press('Escape')
     restored.locator('#openFile').set_input_files(dict(name='reopen.illustro',mimeType='application/octet-stream',buffer=base64.b64decode(saved)))
     restored.wait_for_function("document.querySelector('#ihApp').hidden&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled")
     for key2,expected in [(None,out),('undo',before),('redo',out)]:
      if key2:
       restored.click('#'+key2)
       expect(restored.locator('#'+key2)).to_have_attribute('aria-busy','false')
      open_export(restored)
      with restored.expect_download() as item:restored.click('#exportRun')
      with Image.open(item.value.path()) as result:assert result.convert('RGBA').tobytes()==expected.tobytes()
      print('portable pixel match',key2)
      if os.getenv('COMPAT_URL') and filled:
       assert displayed('compat-'+str(key2),restored)==(original if key2=='undo' else filled)
    finally:restored.context.close()
   bounds=before.getchannel('A').getbbox()
   assert bounds
   x,y,X,Y=bounds
   def a(q):return out.getpixel((int(x+q*(X-x)),(y+Y)//2))[3]
   print(key,bounds,[a(q) for q in (.18,.5,.82)])
   assert a(.18)>0
   if key!='tap' and 'base/' not in url:assert not a(.5) and a(.82)
  history('undo')
  if key!='loop' or not os.getenv('ROUNDTRIP'):checkpoint(key+'-undo')
  assert displayed(key+'-undo')==original
  if before:assert before.tobytes()==png().tobytes()
  history('redo')
  if key!='loop' or not os.getenv('ROUNDTRIP'):checkpoint(key+'-redo')
  assert displayed(key+'-redo')==filled
  if before:assert out.tobytes()==png().tobytes()
  history('undo')
  if key!='loop':checkpoint(key+'-reset')
 def gradient():
  tool('adjust');start=time.monotonic();cmd('gradientMap')
  rail=l('.gradient-map-track');rail.wait_for();report('gradientControls',start)
  p.wait_for_function("!document.querySelector('.gradient-map-editor').inert")
  rail.click(position={'x':95,'y':20})
  expect(rail.locator('button')).to_have_count(3);report('gradientReadyAndAdd',start)
  start=time.monotonic()
  old=l('#canvas').get_attribute('data-revision-id')
  tool('paint')
  expect(l('#canvas')).not_to_have_attribute('data-revision-id',old)
  expect(l('#undo')).to_be_enabled()
  report('gradientCommitControl',start)
 try:
  if mode=='gradient':
   gradient()
   p.wait_for_timeout(900)
   changed=displayed('gradient')
   for direction,expected in [('undo',original),('redo',changed)]:
    history(direction)
    for delay in [600,1200,2400,4500]:
     p.wait_for_timeout(delay)
     if displayed('gradient-'+direction)==expected:break
    else:print('gradient history mismatch',direction,l('#status').text_content(),flush=True)
   return
  if os.getenv('IDLE_COPY'):
   assert os.getenv('ROUNDTRIP') and before
   fill('loop',[(330,300),(730,300),(730,540),(330,540),(330,300)])
   return
  if mode=='selection':
   c('#studioLayerTarget')
   for i in range(6):
    eye=l('#layerPageList .layer-visibility').first
    label=eye.get_attribute('aria-label')
    start=time.monotonic();eye.click()
    expect(eye).not_to_have_attribute('aria-label',label)
    report('visibilityControl',start)
    if os.getenv('VISIBILITY_PROBE'):
     p.wait_for_function('i=>layerSamples.length>i',arg=i,timeout=12000)
     elapsed=p.evaluate('layerSamples.at(-1)')
     image=displayed('visibility'+str(i))
     if i==0:hidden=image
     assert hidden and hidden!=original and image==(original if i%2 else hidden)
     print('layerInstalled',round(elapsed,1))
   if os.getenv('VISIBILITY_EDIT'):
    assert os.getenv('VISIBILITY_PROBE')
    tool('paint');drag([(410,370),(495,465)])
    expect(l('#studioStroke')).to_be_visible()
    p.wait_for_timeout(1200)
    changed=displayed('edited')
    assert changed!=original
    c('#studioLayerTarget')
    for i in [6,7]:
     l('#layerPageList .layer-visibility').first.click()
     p.wait_for_function('i=>layerSamples.length>i',arg=i,timeout=12000)
     assert displayed('post-edit-'+str(i))==(hidden if i==6 else changed)
    swaps=p.evaluate('layerSwaps')
    print('visibilitySwaps',json.dumps(swaps))
    assert not swaps[0] and not swaps[6] and any(swaps[1:6])
   tool('selection');p.wait_for_timeout(450)
   drag([(510+100*math.cos(i*math.pi/24),400+60*math.sin(i*math.pi/24)) for i in range(49)],True)
   expect(l('.c06-selection-notice')).to_contain_text('選択中')
   print('held ellipse')
   return
  if mode=='rotate':
   for angle in ('24','0'):
    tool('adjust');cmd('transform')
    panel=l('[data-tool-panel=transform]')
    field=panel.get_by_label('角度（°）',exact=True)
    field.wait_for()
    print('previous angle',field.input_value())
    if angle=='0':assert float(field.input_value())==24
    start=time.monotonic();field.fill(angle);field.press('Tab')
    p.wait_for_function("document.querySelector('.surface canvas[aria-hidden=true]')!==null",timeout=8000)
    report('rotationOverlay',start)
    start=time.monotonic();tool('paint')
    expect(panel).to_contain_text('変形を適用しました。')
    report('rotationCommit',start)
    p.wait_for_timeout(500)
   assert before.tobytes()==png().tobytes()
   print('restored original pixels')
   return
  if mode=='routes':
   tool('smartFill')
   panel=l('[data-tool-panel=smartFill]')
   trigger=panel.locator('label:has-text("塗る範囲") .workspace-choice')
   expect(trigger).to_contain_text('線画から自動判定')
   def choose(text):
    trigger.click();p.get_by_role('option',name=text,exact=True).click()
    expect(trigger).to_contain_text(text)
   def tap(x):
    prior=l('#canvas').get_attribute('data-revision-id')
    p.mouse.click(x,400)
    expect(l('#canvas')).not_to_have_attribute('data-revision-id',prior)
    expect(panel).to_have_attribute('aria-busy','false')
   choose('同じ色');tap(420);colour=png()
   history('undo');assert png().tobytes()==before.tobytes()
   choose('線画から自動判定');tap(420);first=png()
   tap(630);second=png()
   assert first.tobytes()!=second.tobytes()
   history('undo');assert first.tobytes()==png().tobytes()
   history('redo');assert second.tobytes()==png().tobytes()
   print('explicit color, switch to automatic, two same-layer fills and exact history',colour.getbbox())
   return
  if mode not in ('effects','reedit'):
   fill('tap',[(425,400)])
   fill('cross',[(420,400),(630,400)])
   fill('loop',[(330,300),(730,300),(730,540),(330,540),(330,300)])
   if mode=='fill':return
  tool('adjust');start=time.monotonic();cmd('filters')
  effect=l('.raster-effects')
  effect.get_by_label('元の透明度を保つ',exact=True).uncheck()
  expect(effect).to_contain_text('プレビュー中',timeout=90000);report('gaussianPreview',start)
  start=time.monotonic();tool('paint')
  expect(effect).to_contain_text('レイヤーに反映しました',timeout=90000);report('gaussianCommit',start)
  if mode=='reedit':
   tool('adjust');cmd('filters')
   effect.get_by_role('button',name='保存した設定を開く',exact=True).click()
   expect(effect).to_contain_text('の効果設定を開きました')
   field=effect.get_by_label('半径（px）',exact=True)
   for r in ['3','8','4','6']:field.fill(r)
   expect(effect).to_contain_text('プレビュー中')
   tool('paint');expect(effect).to_contain_text('レイヤーに反映しました')
   print('reedited')
  history('undo');history('redo');history('undo')
  gradient()
 except Exception:
  print(l('#status').text_content(),l('[data-tool-panel=smartFill] output').all_text_contents(),file=sys.stderr);raise
 finally:
  done.set();print('peak_child_rss_mib',round(peak[0]/1048576,1),flush=True);p.context.close()
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
 for size in sys.argv[2:]:run(b,sys.argv[1],int(size))
