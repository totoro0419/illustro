"""Add either recorded layout to the common drawing and comparison scenes."""
from base64 import b64encode,b64decode
from pathlib import Path
from tempfile import TemporaryDirectory
import json,os,subprocess
from playwright.sync_api import sync_playwright

def uri(data):
 return 'data:image/png;base64,'+b64encode(data).decode()

def render(ids,*,wide=False,source=Path('.')):
 def still(i,t):
  cmd='ffmpeg -loglevel error -ss'.split()+[str(t),'-i',source/('TIP-%03d.mp4'%i)]+ '-frames:v 1 -vcodec png -threads 1 -f image2pipe -'.split()
  return uri(subprocess.check_output(cmd))
 if wide:
  directory=Path('art/wide')
  meta=json.loads((directory/'frames.json').read_text())
  keys={2:['pickLeaf','pointLeaf','chooseLeaf','confirmLeaf','pickFace','pointFace','chooseFace','confirmFace','done'],
        3:['scarf','stroke'],6:['fill'],59:['shapes','layer','upper','modes','apply'],
        110:['effects','filters','types','gauss','outline','order','swapped'],123:['effects','filters','types']}
  names={'start'}.union(*(keys[i] for i in ids))
  shots={name:uri((directory/(name+'.png')).read_bytes()) for name in names}
  if 110 in ids:shots['star']=still(110,0)
 else:
  shots={f.stem[6:]:uri(f.read_bytes()) for f in Path('art').glob('entry-*.png')}
  for name in ('before','white'):
   shots[name]=uri(Path('art/'+name+'.png').read_bytes())
  if 59 in ids:shots['base59']=still(59,0)
 if 6 in ids:shots['blank']=uri(Path('art/blank.png').read_bytes())
 for i,t in [(59,6),(110,4.5),(123,.1)]:
  if i in ids:shots['art'+str(i)]=still(i,t)
 with sync_playwright() as pw, TemporaryDirectory(dir='.') as tmp:
  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  p=b.new_page()
  for file in ('art.js','pointer.js'):p.evaluate(Path(file).read_text())
  if wide:p.evaluate(Path('wide.js').read_text(),{'files':shots,'frames':meta})
  else:p.evaluate(Path('entry.js').read_text(),shots)
  for i in ids:
   stem='TIP-%03d'%i
   name=stem+('-wide' if wide else '')
   count=p.evaluate('entryFrame',[i,-1])
   def frame(n,form='image/png'):return b64decode(p.evaluate('entryFrame',[i,n,form]))
   if os.environ.get('PROOF'):
    for n in range(20,count,32):
     Path('art/%s-proof-%03d.png'%(name,n)).write_bytes(frame(n))
    continue
   work=Path(tmp)
   intro=work/'intro.mp4'
   cmd='ffmpeg -loglevel error -y -f image2pipe -vcodec png -framerate 30 -i - -an -c:v libx264 -threads 2 -preset veryfast -crf 16 -pix_fmt yuv420p'.split()
   if wide:cmd[cmd.index('16')]='19';cmd[cmd.index('veryfast')]='medium'
   proc=subprocess.Popen(cmd+[intro],stdin=subprocess.PIPE)
   with proc.stdin:
    for n in range(count):proc.stdin.write(frame(n))
   if proc.wait():raise RuntimeError(name)
   src=source/(stem+'.mp4')
   # The scarf stroke is drawn in the opening itself. Resume at the panel.
   if i==3:
    subprocess.run('ffmpeg -loglevel error -y -ss 1.6 -i'.split()+[src]+'-c:v libx264 -crf 15 -threads 2 -pix_fmt yuv420p'.split()+[work/'tail.mp4'],check=True)
    src=work/'tail.mp4'
   # On a wide screen the picker is a command, not a long press.
   listing=work/'join.txt'
   tail='' if wide and i==2 else "file '"+str(src.absolute())+"'\n"
   listing.write_text("file 'intro.mp4'\n"+tail)
   subprocess.run('ffmpeg -loglevel error -y -f concat -safe 0 -i'.split()+[listing]+'-c copy -movflags +faststart'.split()+[work/'result.mp4'],check=True)
   (work/'result.mp4').replace(name+'.mp4')
   Path(name+'.webp').write_bytes(frame(42 if i==3 else 12,'image/webp'))
   print(name,'intro',count/30,flush=True)
  b.close()
