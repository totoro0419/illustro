"""From tips/pilot: python full/movie.py early mid fx late"""
from capture import *
from playwright.sync_api import sync_playwright
from base64 import b64encode,b64decode
import subprocess,io,time,functools
from PIL import Image
from http.server import HTTPServer,BaseHTTPRequestHandler
import threading
blobs=[]
class Pipe(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  self.send_response(200);self.end_headers();self.wfile.write(b"<!doctype html>")
 def do_POST(self):
  raw=self.rfile.read(int(self.headers['Content-Length']))
  blobs.extend(b64decode(item) for item in raw.split(b','))
  self.send_response(200);self.end_headers()
srv=HTTPServer(('127.0.0.1',0),Pipe)
threading.Thread(target=srv.serve_forever,daemon=True).start()
import numpy as np
out=Path(os.getenv('OUT','art/videos'));out.mkdir(exist_ok=True)
start=time.time()
@functools.lru_cache(maxsize=30)
def photo(f,m):
 img=Image.open(f).convert('RGB')
 small=np.asarray(img.resize((390,830) if m else (1400,930)))
 mask=np.all(small>=253,axis=-1)
 x,y=(190,278) if m else (463,450)
 def run(v,i):
  l=r=i
  while l and v[l-1]:l-=1
  while r<len(v) and v[r]:r+=1
  return l+2,r-2
 paper=None
 if mask[y,x]:
  a,b=run(mask[y],x);c,d=run(mask[:,a:b].all(1),y)
  if b-a>(275 if m else 432) and d-c>(180 if m else 380) and a>=(5 if m else 74):paper=[a,c,b,d]
 return 'data:image/png;base64,'+b64encode(f.read_bytes()).decode(),paper
def label(data,kicker):
 a=data['seq'][-1]
 name={'#studioBrush':'ブラシ','#handTools':'道具一覧','#studioLayerTarget':'レイヤー','#studioSettings':'設定','#studioColor':'描画色','#commandSearchOpen':'機能検索','#viewActionsOpen':'表示','#fileActionsOpen':'作品','#studioStroke':'この一筆','#quickBrushSettings':'ブラシ設定','#smartFill':'塗りつぶし','#layer':'レイヤー','#layerBlendMode':'合成モード','#fillMode':'塗り方','#selectionMethod':'選択方法','#ihStart':'新規作成','#ihNavWorks':'マイ作品','#layerSettingsTrigger':'レイヤー詳細','#studioEffects':'効果','#addLayerPage':'レイヤー追加','#ihAdvanced > summary':'詳細設定','#exportImage':'書き出し','#save':'保存','#handSwapColor':'直前の色'}.get(a,a[1:] if a[0]=='?' else data['label'])
 return name if 0<len(name)<=13 and not any(w in name for w in ('#','px','現在の','Layer','%','/')) else kicker
def encoder(file):
 return subprocess.Popen(('ffmpeg -loglevel error -y -threads 1 -f image2pipe -vcodec mjpeg -framerate 30 -i - -filter_threads 1 -an -c:v libx264 -threads 2 -preset superfast -crf 17 -pix_fmt yuv420p -movflags +faststart').split()+[str(file)],stdin=subprocess.PIPE)
def frames(mode,n,first=0):
 for i in range(0,n,45):
  blobs.clear()
  p.evaluate("""async ([mode,i,n])=>{const data=pack(mode,i,n);await fetch('/',{method:'POST',body:data.join(',')})}""",[mode,first+i,min(n-i,45)])
  assert len(blobs)==min(n-i,45)
  yield from blobs
def run(group,k,v):
 name='TIP-%03d'%int(k)
 p.evaluate('([n,id])=>prepare(n,id)',[group.capitalize(),int(k)])
 def sample(t):return next(frames('body',1,t))
 cover=sample(148)
 proof=Path('art/full')/(k+'.jpg');proof.write_bytes(cover)
 if os.getenv('PROOF'):
  for n in (20,86):Path('art/full/'+k+'-'+str(n)+'.jpg').write_bytes(sample(n))
  return
 body=None
 for m in (False,True):
  seq=route(v,m);files=[path(m,seq[:j+1]) for j in range(len(seq))]
  dest=out/(name+('' if m else '-wide'))
  if (dest.with_suffix('.mp4').exists() and not os.getenv('REBUILD')) or not files:continue
  if any(not f.with_suffix('.json').exists() for f in files):continue
  shots=[json.loads(f.with_suffix('.json').read_text()) for f in files]
  if any(not d['hit'] or d['disabled'] for d in shots):continue
  if not body:body=list(frames('body',180))
  tmp=dest.with_suffix('.stage.mp4');proc=encoder(tmp)
  with proc.stdin:
   for i,(f,d) in enumerate(zip(files,shots)):
    src,paper=photo(f.with_suffix('.png'),m)
    p.evaluate('args=>slide(args)',dict(d,src=src,m=m,paper=paper,art=('data:image/jpeg;base64,'+b64encode(cover).decode()) if paper and seq[0]!='@draw' else None,label=label(d,v[0])))
    if i==0:
     dest.with_suffix('.webp').write_bytes(b64decode(p.evaluate("pack('intro',18,1,'image/webp')[0]")))
    for frame in frames('intro',39 if i==0 else 35):proc.stdin.write(frame)
   for frame in body:proc.stdin.write(frame)
  assert proc.wait()==0
  tmp.replace(dest.with_suffix('.mp4'))
  print(name,'mobile' if m else 'wide',round(time.time()-start,1),flush=True)
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-gpu','--no-proxy-server'])
 for group in sys.argv[1:]:
  p=browser.new_page();p.goto('http://127.0.0.1:'+str(srv.server_port))
  for src in ('pointer.js','art/full/engine.js','full/'+group+'.js','full/movie.js'):p.add_script_tag(path=src)
  for k,v in read(group).items():
   if os.getenv('ONLY') and k not in os.getenv('ONLY').split(','):continue
   if int(k)%int(os.getenv('DIV','1'))!=int(os.getenv('PART','0')):continue
   try:run(group,k,v)
   except Exception:traceback.print_exc();print('FAILED',k,flush=True)
  p.close()
 browser.close()
