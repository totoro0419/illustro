"""Run in tips/pilot with the disposable studio build. Cache by full interaction path."""
import os,sys,json,hashlib,traceback
from pathlib import Path
import collections
def read(name):return json.loads(Path('full/'+name+'.json').read_text())
def route(v,m):return v[3] if m and len(v)>3 else v[2]
def path(m,seq):
 return Path('art/full')/(('s' if m else 'w')+hashlib.sha1(json.dumps(seq).encode()).hexdigest()[:14])
def draw(p):
 w=p.viewport_size['width'];x=118 if w<600 else 370;y=380
 p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+(150 if w<600 else 260),y+26,steps=9);p.mouse.up();p.wait_for_timeout(400)
def loc(p,a):
 if a.startswith('~'):l=p.get_by_text(a[1:],exact=False)
 elif a[0] in '#.[>' or a.startswith('button['):l=p.locator(a)
 else:l=p.get_by_text(a,exact=True)
 return l.filter(visible=True).first
def capture(p,m,seq,click):
 a=seq[-1];dst=path(m,seq)
 if a in ('@draw','@touch'):l=p.locator('#canvas')
 elif a.startswith('?'):
  field=p.locator('input[aria-label="機能検索"]');field.fill(a[1:]);p.wait_for_timeout(200)
  l=p.locator('.c04-command-run').filter(has_text=a[1:]).first
 else:l=loc(p,a)
 l.wait_for(state='visible',timeout=1700)
 if a not in ('@draw','@touch'):l.scroll_into_view_if_needed(timeout=2800)
 if a=="手描き線の形状補正":l.evaluate('e=>e.scrollIntoView({block:"center",behavior:"instant"})')
 p.wait_for_timeout(95)
 if not dst.with_suffix('.json').exists():
  box=l.bounding_box()
  assert box
  info=l.evaluate('''e=>{const r=e.getBoundingClientRect(),s=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
  return [e.getAttribute("aria-label")||e.title||e.innerText||e.closest("label")?.innerText||"",e.matches(':disabled'),s&&(e.contains(s)||s.contains(e))]}''')
  if a in ('@draw','@touch'):
   box=dict(x=110 if m else 370,y=363,width=165 if m else 262,height=54)
   info=['一筆描く' if a=='@draw' else '指で',False,True]
  p.mouse.move(5,54);p.wait_for_timeout(65)
  p.screenshot(path=str(dst)+'.png',animations='disabled',timeout=9500)
  data=dict(seq=seq,rect=[round(box[k],1) for k in ['x','y','width','height']],label=info[0].strip().split('\n')[0][:40],disabled=info[1],hit=info[2])
  if info[1] or not info[2]: print('check',m,seq,info,flush=True)
  dst.with_suffix('.json').write_text(json.dumps(data,ensure_ascii=False))
 if click:
  if a=='@draw':draw(p)
  elif m:l.tap(timeout=6000)
  else:l.click(timeout=6000)
  p.wait_for_timeout(335)
if __name__=='__main__':
 Path('art/full').mkdir(parents=True,exist_ok=True)
 exec(Path('base.py').read_text().replace('8875',os.getenv('PORT','8876')).replace('750)','280)'))
 for group in sys.argv[1:]:
  rows=read(group)
  for m in [False,True]:
   if os.getenv('MODE') and int(os.getenv('MODE'))!=int(m):continue
   routes=collections.defaultdict(dict)
   for k,v in rows.items():
    seq=route(v,m)
    if all(path(m,seq[:j+1]).with_suffix('.json').exists() for j in range(len(seq))):continue
    routes[tuple(seq[:-1])][seq[-1]]=k
   for pref,ends in routes.items():
    print('capture',m,pref,ends,flush=True)
    p=None
    try:
     p=page(1.5)
     p.set_default_timeout(1800)
     if m:p.set_viewport_size(dict(width=390,height=830));p.wait_for_timeout(430)
     if (pref or list(ends))[0].startswith('#ih'):
      p.click('#home',timeout=4500);p.wait_for_timeout(900)
     for i,a in enumerate(pref):capture(p,m,pref[:i+1],True)
     for a,k in ends.items():
      try:capture(p,m,(*pref,a),False)
      except Exception as e:print('FAIL',k,a,str(e)[:100],flush=True)
     Path('/tmp/list'+str(int(m))+'-'+str(next(iter(ends.values())))).write_text(p.evaluate('''()=>[...document.querySelectorAll("button,summary,input,select,label,h2,h3")].filter(e=>e.offsetWidth&&e.offsetHeight&&!e.closest('[inert]')).map(e=>e.id+"="+(e.ariaLabel||e.title||e.innerText||"").slice(0,30)).join(" ")'''))
    except Exception as e:print('FAIL prefix',pref,str(e)[:190],flush=True)
    if p:p.close()
 b.close()
