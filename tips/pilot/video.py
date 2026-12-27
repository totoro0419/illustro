"""Drive the JavaScript scenes in Chromium and pipe frames to FFmpeg."""
from base64 import b64encode,b64decode
from pathlib import Path
import os,subprocess,sys
from playwright.sync_api import sync_playwright

lengths={2:7.6,3:10.2,6:7.4,59:7.4}
def render(ids):
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
  p=b.new_page()
  p.evaluate(Path('art.js').read_text())
  p.evaluate('async src=>window.mixTip=(await import(URL.createObjectURL(new Blob([src],{type:"text/javascript"})))).blendArtworkPixel',Path('studio/packages/brush-rt/src/layer-blending.mjs').read_text())
  p.evaluate(Path('blocks.js').read_text())
  files=[]
  if 2 in ids:files+=['pickLeaf','pickFace']
  if 3 in ids:files+=['before','white','stroke','picker','hue','chosen','gold','thin','style','more','final']
  if 6 in ids:files+=['blank','fill0','fill1','fill2']
  p.evaluate(Path('pointer.js').read_text())
  p.evaluate(Path('scenes.js').read_text(),{name:'data:image/png;base64,'+b64encode(Path('art/'+name+'.png').read_bytes()).decode() for name in files})
  for i in ids:
   path='TIP-%03d'%i
   count=round(lengths[i]*30)
   def frame(n,form='image/png'):return b64decode(p.evaluate('tipFrame',[i,n,count,form]))
   if os.environ.get('PROOF'):
    for t in {2:[.84,2.25,2.9,4.55,6.02,6.6],3:[1,2.29,2.86,3.5,4.42,5.56,6.63,7.7,8.71,9.2],6:[.61,.83,1.05,3,4.69,5.52,6.4],59:[0,2.5,6]}[i]:
     Path('art/%s-%03d.png'%(path,round(t*30))).write_bytes(frame(round(t*30)))
    continue
   cmd='ffmpeg -loglevel error -y -f image2pipe -vcodec png -framerate 30 -i - -an -c:v libx264 -threads 2 -preset veryfast -crf 17 -pix_fmt yuv420p -movflags +faststart'.split()
   proc=subprocess.Popen(cmd+[path+'.mp4'],stdin=subprocess.PIPE)
   with proc.stdin:
    for n in range(count):proc.stdin.write(frame(n))
   if proc.wait():raise RuntimeError(path)
   Path(path+'.webp').write_bytes(frame({2:55,3:276,6:192,59:180}[i],'image/webp'))
   print(path,'done',flush=True)
  b.close()
if __name__=='__main__':render(list(map(int,sys.argv[1:])) or list(lengths))
