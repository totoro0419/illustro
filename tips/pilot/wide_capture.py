"""Record wide editor clicks with their actual control and canvas coordinates."""
from pathlib import Path
import json
exec(open('base.py').read())
dest=Path('art/wide')
dest.mkdir(parents=True,exist_ok=True)
scale=2
meta={}
def new():
 global p
 p=page(scale)
 p.evaluate(Path('art.js').read_text())
 p.evaluate(Path('blocks.js').read_text())
 p.set_default_timeout(7500)
def ready():
 p.wait_for_function('!getTip().surface.busy && !getTip().surface.inputBarrier')
 p.wait_for_timeout(280)
def add(image,name):
 p.evaluate('tipAdd('+image+','+json.dumps(name)+')')
 ready()
def bounds():
 return p.evaluate('''()=>{const s=getTip().surface,r=document.querySelector('#canvas').getBoundingClientRect(),
 a=s.documentToScreen({x:0,y:0}),b=s.documentToScreen({x:600,y:600});
 return [a.x+r.x,a.y+r.y,b.x-a.x,b.y-a.y]}''')
def pos(x,y):
 a,b,w,h=bounds()
 return (a+w*x/600,b+h*y/600)
def shot(key,**targets):
 p.mouse.move(80,60)
 p.wait_for_timeout(350)
 data={'paper':bounds()}
 for name,target in targets.items():
  loc=p.locator(target) if isinstance(target,str) else target
  r=loc.bounding_box()
  assert r,(key,name)
  data[name]=[round(r[k],2) for k in ('x','y','width','height')]
 meta[key]=data
 print(key,data,flush=True)
 p.screenshot(path=str(dest/(key+'.png')),animations='disabled')
 (dest/'frames.json').write_text(json.dumps(meta))
def text(name):
 return p.get_by_text(name,exact=True).filter(visible=True).first
def pick(name,x,y,slug):
 shot('pick'+slug,tool='#studioPick')
 p.click('#studioPick')
 ready()
 shot('point'+slug)
 p.mouse.click(*pos(x,y))
 dlg=p.locator('.layer-pick-dialog')
 row=dlg.locator('label').filter(has_text=name)
 row.wait_for()
 choose=dlg.locator('button[value=choose]')
 shot('choose'+slug,row=row,choose=choose)
 row.click()
 shot('confirm'+slug,row=row,choose=choose)
 choose.click()
 dlg.wait_for(state='detached')
 ready()
 assert p.evaluate('getTip().controller.selectedLayer.name')==name
def paint():
 new()
 shot('start',fill='#smartFill',pick='#studioPick',layer='#layer',fx='#studioEffects')
 p.evaluate('coral()')
 p.click('#smartFill')
 shot('fill',mode='#fillMode')
 p.click('#paint')
 p.close()
def tanuki():
 new()
 for l,n in [('bg','背景'),('body','からだ'),('face','顔'),('leaf','葉っぱ'),('scarf','マフラー')]:
  add(l,n)
 p.evaluate('getTip().surface.setForegroundColor([1,1,1]);getTip().surface.setSize(17);getTip().surface.setForceFade(false)')
 shot('scarf',brush='#paint')
 m=p.mouse
 for i in range(41):
  u=i/40
  m.move(*pos(151+256*u,354+118*u*(1-u)))
  if not i:m.down()
 m.up();ready();p.wait_for_timeout(550)
 shot('stroke',tool='#studioStroke')
 p.click('#studioStroke')
 p.locator('#strokePage').wait_for()
 p.click('#studioStroke')
 p.close()
 new()
 for l,n in [('bg','背景'),('body','からだ'),('face','顔'),('leaf','葉っぱ'),('scarf','マフラー')]:
  add(l,n)
 pick('葉っぱ',296,108,'Leaf')
 pick('顔',345,245,'Face')
 shot('done')
 p.close()
def blend():
 new()
 add('(()=>{const c=init();ctx().drawImage(blocks,100,60);return c})()','図形')
 shot('shapes',tool='#layer')
 p.click('#layer')
 shot('layer',add='#addLayerPage')
 p.click('#addLayerPage')
 shot('upper',mode='#layerBlendMode')
 p.click('#layerBlendMode')
 multiply=p.get_by_role('button',name='乗算',exact=True).first
 shot('modes',multiply=multiply)
 multiply.click()
 shot('apply',apply='button[value=apply]:visible')
 p.click('button[value=apply]:visible')
 p.close()
def effects():
 new()
 p.mouse.move(450,359);p.mouse.down();p.mouse.move(550,452,steps=8);p.mouse.up()
 ready()
 p.click('#studioEffects')
 summary='.raster-effects > summary'
 shot('effects',section=summary)
 p.click(summary)
 types=text('種類を選ぶ')
 shot('filters',types=types)
 types.click()
 gauss=text('ガウスぼかし')
 lens=text('レンズぼかし')
 shot('types',gauss=gauss,lens=lens)
 gauss.click()
 more=text('＋ 効果を追加')
 shot('gauss',more=more)
 more.click()
 outline=text('縁取り')
 outline.scroll_into_view_if_needed()
 shot('outline',outline=outline)
 outline.click()
 down=p.locator('button[aria-label="効果を後ろへ"]:visible').first
 shot('order',down=down)
 down.click()
 shot('swapped',down=down)
 p.close()
if __name__=='__main__':
 import sys
 parts={'paint':paint,'tanuki':tanuki,'blend':blend,'effects':effects}
 if len(sys.argv)>1 and (dest/'frames.json').exists():meta.update(json.loads((dest/'frames.json').read_text()))
 try:
  for part in sys.argv[1:] or parts:parts[part]()
 finally:b.close()
