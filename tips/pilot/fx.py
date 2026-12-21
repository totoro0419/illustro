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
E(open('fx.js').read())
for s in ['poster','sea','icon']:save(s,s)
for i,s in enumerate(['multiply','linear-dodge','overlay']):save('blend'+str(i),"blend('"+s+"')")
for i in [0,1]:save('fx'+str(i),'fx('+str(i)+')')
for i in range(18,94,3):save('lens'+str(i),'lens('+str(i)+')')
save('mask','partial(100,true)')
save('weak','partial(30,false)')
save('triangle','lens(60,3)')
