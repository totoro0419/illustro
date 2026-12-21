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
E("""()=>{let g=flower.getContext("2d"),d=g.getImageData(0,0,600,600);for(let i=0;i<d.data.length;i+=4)if(d.data[i+2]>170)d.data[i+3]=0;g.putImageData(d,0,0)}""")
add('flower','花')
m=p.mouse
E("document.querySelector('#smartFill').click()");wait(1000)
E("coral()")
crop('blank')
for i,pts in enumerate([[(300,145)],[(124+352*j/28,203) for j in range(29)],[(300+276*math.sin(j*.1),300-276*math.cos(j*.1)) for j in range(64)]]):
 for j,q in enumerate(pts):
  m.move(*pos(*q))
  if j==0:m.down()
  if j==len(pts)-2 and i:crop('guide'+str(i))
 m.up();wait(1800);crop('fill'+str(i))
 print(p.inner_text('#status')[:80])
 snap('check'+str(i));E("document.querySelector('#undo').click()");wait(750)
