#!/usr/bin/env bash
# Run in a disposable clean checkout only. All substitutions are build-only.
set -euo pipefail
git diff --quiet HEAD -- apps packages
export VITE_COMMIT_SHA=$(git rev-parse HEAD)
npm ci --no-audit --no-fund --ignore-scripts
node scripts/r2-ui-overhaul/prepare-preview.mjs --action-workspace-editor --adaptive-workspace
npm run brush:build >/dev/null
npm --workspace @illustro/editor exec -- tsc --noEmit
npm --workspace @illustro/editor exec -- vite build --base=/illustro/adaptive-workspace/
cd apps/editor/dist
grep -q 'illustro-preview-cache:illustro-adaptive-workspace:' sw.js
printf '{"sourceCommit":"%s","storageNamespace":"illustro-adaptive-workspace"}\n' "$VITE_COMMIT_SHA" > release.json

# Isolated interaction check. Build a second entry in the runner's temp area,
# never add probes to dist or to the published site.
(
  set -e
  cd ../../..
  export TMP_PREVIEW="$RUNNER_TEMP/interaction/illustro/adaptive-workspace"
  mkdir -p "$TMP_PREVIEW"
  npm --workspace @illustro/editor exec -- vitest run src/transform/previewQuality.test.ts
  python -m pip install --quiet playwright
  git fetch --quiet --depth=1 origin 4fead48fe1ead494f9a0f743e3686141d9cb434a
  git show FETCH_HEAD:apps/editor/src/transform/dragPreview.ts > apps/editor/src/transform/baselineProbe.ts
  cat >> apps/editor/src/main.ts <<'TEST'
import {dragPreview as baselineProbe} from './transform/baselineProbe';
Object.assign(window,{testApp:{
  get surface(){return surface},get ctrl(){return controller},get sel(){return c06Selection},
  get busy(){return !documentReady||historyPending||geometryBusy||surface?.busy||surface?.hasUncommittedInput},
  openWork,barrier:()=>persistence.barrier(),effects:rasterEffectPanel,gradient:gradientMapPanel,
  color:(value)=>{foreground.begin();foreground.commit(fromHex(value))},
  async pixels(){let id=controller.selectedLayerId;return (await surface.captureDocumentLayers(new Set([id]))).get(id)},
  baselineProbe
}});
TEST
  npm --workspace @illustro/editor exec -- vite build --base=/illustro/adaptive-workspace/ --outDir="$TMP_PREVIEW" > /dev/null
  cd "$RUNNER_TEMP/interaction"
  python -m http.server --bind 127.0.0.1 8675 > /dev/null 2>&1 &
  server=$!
  trap 'kill "$server"' EXIT
  python -u - <<'PY'
import base64,shutil,traceback
from playwright.sync_api import sync_playwright
pw=sync_playwright().start()
browser=pw.chromium.launch(executable_path=shutil.which('google-chrome'),args=['--enable-unsafe-swiftshader','--no-sandbox'])
p=browser.new_page(viewport={'width':1280,'height':850},service_workers='block',locale='ja-JP')
p.set_default_timeout(12000)
p.on('pageerror',lambda e:print('CHECK page error',str(e)[:300]))
p.goto('http://127.0.0.1:8675/illustro/adaptive-workspace/?perf=1')
ev=p.evaluate
wait=p.wait_for_function
def shot(name):
    raw=p.screenshot(clip={'x':x-150,'y':y-105,'width':300,'height':215},type='jpeg',quality=91)
    data=base64.b64encode(raw).decode()
    for i in range(0,len(data),1900):print('FRAME',name,data[i:i+1900])
def stop():
    p.wait_for_timeout(150)
    wait('!testApp.busy')
def act(id):
    ev("id=>document.getElementById(id).click()",id)
def state():
    return ev("""()=>[testApp.ctrl.document.head,document.querySelector('#status').textContent,testApp.ctrl.layers.length,testApp.busy]""")
def attempt(name,fn):
    try:fn()
    except Exception as e: print('CHECK',name,'failed',str(e)[:320],state())
p.click('#ihStart')
if not p.is_visible('#ihNewWidth'):p.click('#ihCanvasSetup > summary')
for dim in ['Width','Height']:p.fill('#ihNew'+dim,'2048')
p.click('#ihNewCreate')
wait('!document.querySelector("#app").inert && !testApp.busy')
p.wait_for_timeout(400)
def center():
    return ev("""()=>{let r=testApp.surface.viewportRect,v=testApp.surface.documentToScreen({x:1024,y:1024});return [Math.round(r.x+v.x),Math.round(r.y+v.y)]}""")
x,y=center()
print('CHECK ready',x,y,state())
def line(points):
    p.mouse.move(x+points[0][0],y+points[0][1]);p.mouse.down()
    for u,v in points[1:]:p.mouse.move(x+u,y+v,steps=6)
    p.mouse.up()
def draw():
    ev('testApp.surface.setViewZoom(1.65)')
    global x,y
    x,y=center()
    ev('testApp.surface.applyPreset({...testApp.surface.preset,size:2})')
    for i in range(4):
        line([(-90,-55+i*17),(35,-35+i*19),(83,20+i*12)])
    stop()
    print('CHECK strokes',ev('testApp.ctrl.committedStrokeCount'),state())
    ev('testApp.surface.setViewZoom(2.3)')
    stop()
attempt('drawing',draw)
def transform():
    global x,y
    ev("""()=>{let alpha=new Uint8Array(2048*2048);for(let i=950;i<1098;i++)alpha.fill(255,i*2048+944,i*2048+1104);
    testApp.sel.replaceActive({width:2048,height:2048,alpha});}""")
    stop()
    ev('''async()=>{window.baseFrame=testApp.baselineProbe({width:2048,height:2048,selection:testApp.sel.active(),replacementOpacity:1},await testApp.pixels())}''')
    act('move')
    wait('testApp.surface.editGesture?.pointEdit')
    p.wait_for_timeout(450)
    x,y=center()
    print('CHECK beforeDrag',x,y,state())
    p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+24,y+23,steps=6)
    wait('document.querySelector("[data-drag-preview]")')
    print('CHECK drag',ev('''()=>{const el=document.querySelector('[data-drag-preview]');window.liveFrame=el;return [el.lastChild.style.transform,[...el.querySelectorAll('canvas')].map(c=>[c.width,c.height])]}'''))
    shot('drag')
    ev("""()=>{baseFrame.frame.style.transform=liveFrame.style.transform;baseFrame.frame.lastChild.style.transform=liveFrame.lastChild.style.transform;liveFrame.replaceWith(baseFrame.frame)}""")
    shot('old')
    ev("baseFrame.frame.replaceWith(liveFrame)")
    h=state()[0]
    p.mouse.up()
    shot('release')
    wait('h=>testApp.ctrl.document.head!==h',arg=h)
    wait('!document.querySelector("[data-drag-preview]")')
    stop()
    shot('commit')
    print('CHECK transform',state())
attempt('transform',transform)
p.mouse.up()
act('paint')
ev('testApp.sel.clear()')
stop()
def fill():
    act('addLayer')
    stop()
    global x,y
    x,y=center()
    line([(-108,-80),(110,-80),(110,80),(-108,80),(-108,-80)])
    stop()
    ev("testApp.color('#3A7EC2')")
    act('smartFill')
    p.wait_for_timeout(500)
    x,y=center()
    print('CHECK layer',state(),x,y)
    def details():
        print('CHECK fill details',ev("""()=>[testApp.sel.active()!==null,!!testApp.surface.editGesture,testApp.surface.editGesture?.fillLoop,
        [...document.querySelectorAll('[data-tool-panel="smartFill"] output')].map(e=>e.textContent).join('/').slice(-230)]"""))
    def tap(dx,dy):
        old=state()[0]
        print('CHECK target',ev("([x,y])=>document.elementFromPoint(x,y)?.outerHTML.slice(0,115)",[x+dx,y+dy]))
        p.mouse.click(x+dx,y+dy)
        p.wait_for_timeout(650)
        details()
        if state()[0]==old:
            wait("id=>testApp.ctrl.document.head!==id",arg=old,timeout=2400)
        stop()
        return state()[0]
    h=state()[0]
    first=tap(0,0)
    ev("testApp.color('#9D3429')")
    p.wait_for_timeout(150)
    last=tap(16,0)
    print('CHECK fills',h,first,last)
    act('undo');stop()
    print('CHECK undo',state()[0]==first)
    act('redo');stop()
    print('CHECK redo',state()[0]==last)
attempt('fill',fill)
act('paint')
stop()
def save():
    stop()
    ev("testApp.barrier()")
    h=state()[0]
    id=ev("testApp.ctrl.document.root.documentId")
    digest="""async()=>{const a=await testApp.pixels();return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a))).join('-')}"""
    pixels=ev(digest)
    p.reload()
    wait('window.testApp && document.querySelector("#ihStart")')
    p.wait_for_timeout(800)
    print('CHECK reopened',ev('id=>testApp.openWork(id)',id))
    stop()
    print('CHECK saved',state()[0]==h,ev(digest)==pixels,state())
attempt('reload',save)
browser.close()
PY
)
