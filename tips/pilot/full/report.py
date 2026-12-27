from capture import *
def check(g):
 for k,v in read(g).items():
  for m in [0,1]:
   seq=route(v,m)
   for n,a in enumerate(seq):
    dst=path(m,seq[:n+1]).with_suffix('.json')
    if not dst.exists():print(k,'sw'[1-m],n,'missing',a);break
    d=json.loads(dst.read_text())
    if d['disabled'] or not d['hit']: print(k,'sw'[1-m],n,'blocked',a);break
for g in sys.argv[1:]:check(g)
