"""Capture the editor at real interaction boundaries for the two tanuki clips."""
exec(open('base.py').read())
p=page()
E=p.evaluate
E(open('art.js').read())
wait=p.wait_for_timeout
def ready():
 p.wait_for_function('!getTip().surface.busy && !getTip().surface.inputBarrier')
 wait(300)
def rect():
 global x,y,k
 x,y,k=E('''()=>{const s=getTip().surface,a=s.documentToScreen({x:0,y:0}),b=s.documentToScreen({x:600,y:600}),r=document.querySelector('#canvas').getBoundingClientRect();return [a.x+r.x,a.y+r.y,(b.x-a.x)/600]}''')
 print('document',x,y,k)
def pos(a,b):return x+a*k,y+b*k
def image(name):
 wait(200);rect()
 p.screenshot(path='art/'+name+'.png',clip=dict(x=x,y=y,width=600*k,height=600*k))
def snap(name,loc):
 wait(180)
 print(name,loc.bounding_box(),loc.inner_text()[:200])
 loc.screenshot(path='art/'+name+'.png')
def selected():
 return E('getTip().controller.selectedLayer.name')
for l,n in [('bg','背景'),('body','からだ'),('face','顔'),('leaf','葉っぱ'),('scarf','マフラー')]:
 E("tipAdd("+l+",'"+n+"')");ready()
print('layers ready',selected())
m=p.mouse
E('getTip().surface.fingerDrawing=false')
def pick(a,b,layer,f):
 rect()
 m.move(*pos(a,b))
 d=p.context.new_cdp_session(p)
 d.send('Input.dispatchTouchEvent',dict(type='touchStart',touchPoints=[dict(x=pos(a,b)[0],y=pos(a,b)[1],id=1)]))
 wait(800);d.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
 d.detach()
 panel=p.locator('.layer-pick-dialog')
 panel.wait_for()
 panel.locator('label').filter(has_text=layer).click()
 snap(f,panel)
 print('choice',panel.locator('button[value=choose]').bounding_box())
 panel.locator('button[value=choose]').click()
 panel.wait_for(state='detached')
 ready()
 assert selected()==layer,selected()
 print('selected',selected())
pick(296,108,'葉っぱ','pickLeaf')
pick(345,245,'顔','pickFace')
# Select the scarf for the next example.
pick(278,383,'マフラー','pickScarf')
E('getTip().surface.setForegroundColor([1,1,1]);getTip().surface.setSize(17);getTip().surface.setForceFade(false)')
image('before')
for i in range(41):
 j=i/40
 pt=pos(151+256*j,354+118*j*(1-j))
 m.move(*pt)
 if not i:m.down()
m.up();wait(1000);ready()
image('white')
print(E('!!getTip().surface.correctionStroke'))
E('showStrokePage()')
wait(650)
s=p.locator('#strokePage')
snap('stroke',s)
s.locator('[data-edit=color]').click()
snap('picker',s)
s.locator('[data-stroke-hue]').evaluate("a=>{a.value='44';a.dispatchEvent(new Event('input'))}")
wait(250);snap('hue',s)
s.locator('.stroke-sv-plane').click(position={'x':207,'y':4})
wait(500);snap('chosen',s)
s.locator('[data-edit=color]').click()
wait(500);snap('gold',s)
image('goldInk')
s.locator('[data-stroke-density]').evaluate("a=>{a.value='50';a.dispatchEvent(new Event('input'))}")
wait(650);snap('thin',s)
image('thinInk')
s.locator('[data-edit=style]').click()
wait(1000);ready()
snap('style',s)
s.locator(':scope > details > summary').click()
snap('more',s)
s.locator('[data-edit=separate]').click()
wait(950);ready()
print('separated',selected())
assert selected()=='取り出した一筆'
image('final')
b.close()
