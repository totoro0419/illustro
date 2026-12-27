"""From tips/pilot, verify publication pairs and decode each completed H.264 stream."""
from pathlib import Path
import os,json,re,subprocess,hashlib,struct,time
from PIL import Image
from capture import read,route
rows={int(i):v for g in ('early','mid','fx','late') for i,v in read(g).items()}
catalog=Path('../../docs/action-workspace/tips/curated-catalog.md').read_text()
ids=[int(i) for i in re.findall(r'^\| TIP-(\d+) .*?\| (?:高|通常) \|',catalog,re.M)]
assert len(ids)==len(set(ids))==154 and set(ids)==(set(rows)|{2,3,6,59,110,123})
dest=Path(os.getenv('OUT','art/videos'))
published=Path(os.getenv('PUBLIC','../../../app/apps/editor/public/tips'))
def verify(i,m):
 name='TIP-%03d'%i+('' if m else '-wide')
 path=(dest if i in rows else published)/name
 video=path.with_suffix('.mp4');poster=path.with_suffix('.webp')
 if not video.exists():return False
 data=video.read_bytes()
 assert data[4:8]==b'ftyp' and data.index(b'moov')<data.index(b'mdat') and b'avc1' in data,name
 stsz=data.rindex(b'stsz')
 count=struct.unpack_from('>I',data,stsz+12)[0]
 mdhd=data.rindex(b'mdhd')
 rate,duration=struct.unpack_from('>II',data,mdhd+16)
 assert duration*30==count*rate and (i not in rows or count==184+35*len(route(rows[i],m))),(name,count,duration,rate)
 tkhd=data.rindex(b'tkhd');w,h=struct.unpack_from('>II',data,tkhd+80)
 assert (w,h)==(960<<16,600<<16),(name,w,h)
 with Image.open(poster) as im:
  im.load();assert im.format=='WEBP' and im.size==(960,600) and im.convert('L').getextrema()[0]<150,name
 fingerprint=hashlib.sha256(data).hexdigest()
 cache=Path('art/full')/(name+'.ok')
 if not cache.exists() or cache.read_text()!=fingerprint:
  subprocess.run(['ffmpeg','-loglevel','error','-xerror','-threads','1','-i',str(video),'-map','0:v:0','-f','null','-'],check=True)
  cache.write_text(fingerprint)
 if i in rows:
  for f in (video,poster):
   target=published/f.name
   if not target.exists() or f.read_bytes()!=target.read_bytes():target.write_bytes(f.read_bytes())
 return True
todo=[(i,m) for i in ids for m in (0,1)]
while todo:
 left=[]
 for i,m in todo:
  if not verify(i,m):left.append((i,m))
  elif len(list(Path('art/full').glob('*.ok')))%20==0:print('decoded',len(list(Path('art/full').glob('*.ok'))),flush=True)
 todo=left
 if todo:
  if not os.getenv('FOLLOW'):raise Exception(todo)
  time.sleep(8)
expected={'TIP-%03d'%i+suffix+ext for i in ids for suffix in ('','-wide') for ext in ('.mp4','.webp')}
assert expected=={p.name for p in published.glob('TIP-*')},'unexpected files'
print('154 pairs · 308 videos · 308 covers · all decoded')
