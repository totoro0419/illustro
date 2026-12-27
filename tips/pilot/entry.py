"""Add the recorded entry paths to freshly rendered demonstration clips."""
from base64 import b64encode,b64decode
from pathlib import Path
from tempfile import TemporaryDirectory
import os,subprocess,json
from playwright.sync_api import sync_playwright

def uri(data,mime='image/png'):
 return 'data:'+mime+';base64,'+b64encode(data).decode()

def render(ids):
 shots={f.stem[6:]:uri(f.read_bytes()) for f in Path('art').glob('entry-*.png')}
 for name in ('before','white','fill2'):
  shots[name]=uri(Path('art/'+name+'.png').read_bytes())
 node="""import {icon} from './studio/apps/editor/src/ui/icons.ts';
 const keys=['editStroke','layers','effects','smartFill','settings'];
 console.log(JSON.stringify(Object.fromEntries(keys.map(k=>[k,icon(k).replaceAll('currentColor','#363855').replaceAll('="24"','="96"')]))));"""
 for name,src in json.loads(subprocess.check_output(['node','--input-type=module','-e',node])).items():
  shots["svg-"+name]=uri(src.encode(),'image/svg+xml')
 def still(i,t):
  cmd='ffmpeg -loglevel error -ss'.split()+[str(t),'-i','TIP-%03d.mp4'%i]+ '-frames:v 1 -vcodec png -threads 1 -f image2pipe -'.split()
  return uri(subprocess.check_output(cmd))
 for i,t in [(59,6),(110,4.5),(123,.1)]:
  if i in ids:shots['art'+str(i)]=still(i,t)
 if 59 in ids:shots['base59']=still(59,0)
 with sync_playwright() as pw, TemporaryDirectory(dir='.') as tmp:
  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
  p=b.new_page()
  for file in ('art.js','pointer.js'):p.evaluate(Path(file).read_text())
  p.evaluate(Path('entry.js').read_text(),shots)
  for i in ids:
   name='TIP-%03d'%i
   count=p.evaluate('entryFrame',[i,-1])
   def frame(n,form='image/png'):return b64decode(p.evaluate('entryFrame',[i,n,form]))
   if os.environ.get('PROOF'):
    for n in range(18,count,39):
     Path('art/view-%03d-%03d.png'%(i,n)).write_bytes(frame(n))
    continue
   work=Path(tmp)
   intro=work/'intro.mp4'
   cmd='ffmpeg -loglevel error -y -f image2pipe -vcodec png -framerate 30 -i - -an -c:v libx264 -threads 2 -preset veryfast -crf 16 -pix_fmt yuv420p'.split()
   proc=subprocess.Popen(cmd+[intro],stdin=subprocess.PIPE)
   with proc.stdin:
    for n in range(count):proc.stdin.write(frame(n))
   if proc.wait():raise RuntimeError(name)
   src=Path(name+'.mp4')
   # The scarf stroke is drawn in the opening itself. Resume at the panel.
   if i==3:
    subprocess.run('ffmpeg -loglevel error -y -ss 1.6 -i'.split()+[src]+'-c:v libx264 -crf 15 -threads 2 -pix_fmt yuv420p'.split()+[work/'tail.mp4'],check=True)
    src=work/'tail.mp4'
   listing=work/'join.txt'
   listing.write_text("file 'intro.mp4'\nfile '"+str(src.absolute())+"'\n")
   subprocess.run('ffmpeg -loglevel error -y -f concat -safe 0 -i'.split()+[listing]+'-c copy -movflags +faststart'.split()+[work/'result.mp4'],check=True)
   (work/'result.mp4').replace(name+'.mp4')
   Path(name+'.webp').write_bytes(frame(51 if i==3 else 7,'image/webp'))
   print(name,'intro',count/30,flush=True)
  b.close()
