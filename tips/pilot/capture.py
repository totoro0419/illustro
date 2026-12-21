exec(open('base.py').read())
p=page();E=p.evaluate
E(open('art.js').read())
def save(n,expr):
 open('art/'+n+'.png','wb').write(base64.b64decode(E('('+expr+').toDataURL().split(",")[1]')))
def wait(t=400):p.wait_for_timeout(t)
def snap(n):wait();p.screenshot(path='art/'+n+'.png')
def add(key,name):E("tipAdd("+key+",'"+name+"')");wait(200)
def rect():
 global x,y,k
 x,y,k=E('''()=>{let s=getTip().surface,a=s.documentToScreen({x:0,y:0}),b=s.documentToScreen({x:600,y:600}),r=document.querySelector('#canvas').getBoundingClientRect();return [a.x+r.x,a.y+r.y,(b.x-a.x)/600]}''')
 print(x,y,k)
def pos(a,b):return x+a*k,y+b*k
def crop(n):
 wait(420);p.screenshot(path='art/'+n+'.png',clip=dict(x=x,y=y,width=600*k,height=600*k))
rect()
for l,n in [('bg','背景'),('face','顔'),('hair','髪')]:add(l,n)
snap('start')
m=p.mouse
def pick(a,b):
 m.move(*pos(a,b));d=p.context.new_cdp_session(p);d.send('Input.dispatchTouchEvent',dict(type='touchStart',touchPoints=[dict(x=pos(a,b)[0],y=pos(a,b)[1],id=1)]));wait(700);d.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
E('getTip().surface.fingerDrawing=false')
pick(269,135);wait(900)
if not p.locator('.layer-pick-dialog').count():E('pickLayerOnCanvas({x:269,y:135})');wait()
def panel(n):
 loc=p.locator('.layer-pick-dialog')
 print(loc.inner_text());loc.screenshot(path='art/'+n+'.png')
panel('pickHair')
p.locator('.layer-pick-dialog button').last.click();wait()
E('pickLayerOnCanvas({x:315,y:352})');wait()
panel('pickFace')
p.locator('.layer-pick-dialog button').last.click();wait()
E('getTip().surface.setForegroundColor([1,1,1])')
for i in range(32):
 pt=pos(149+5*i,180-80*math.sin(i/31*1.48))
 m.move(*pt)
 if not i:m.down()
m.up();wait(800);crop('white')
E('showStrokePage()');wait(650);snap('stroke')
print(E("document.querySelector('[data-stroke-hex]').value"))
E("let h=document.querySelector('[data-stroke-hex]');h.value='#4FE3FF';h.dispatchEvent(new Event('change'))")
wait(500);snap('blue')
E("let a=document.querySelector('[data-stroke-density]');a.value='50';a.dispatchEvent(new Event('input'))")
wait(600);snap('thin')
for v in ['style','separate']:
 p.locator('[data-edit='+v+']').evaluate('el=>el.click()');wait(950);snap(v)
 print(E("getTip().controller.selectedLayer.name"))
