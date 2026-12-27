"""Generate the app's small, local index. No raw HTML or selector escapes the studio."""
from capture import *
import re
rows={}
for group in ('early','mid','fx','late'):
 for k,v in read(group).items():
  assert k not in rows
  rows[k]=v
catalog={}
for line in Path('../../docs/action-workspace/tips/curated-catalog.md').read_text().splitlines():
 if line.startswith('## '):cat=line[3:].split('（')[0]
 if line.startswith('| TIP-') and len(line.split('|'))==8:
  _,ref,name,content,_,_,priority,_=[s.strip() for s in line.split('|')]
  assert ref not in catalog
  catalog[ref]=(name,cat,priority)
pilots={2,3,6,59,110,123}
assert len(catalog)==154 and set(map(int,rows)).union(pilots)=={int(i[-3:]) for i in catalog}
assert not set(map(int,rows)).intersection(pilots)
short={'#studioBrush':'ブラシ一覧','#studioLayerTarget':'レイヤー','#handTools':'下の道具','#commandSearchOpen':'機能検索','#studioColor':'描画色','#viewActionsOpen':'表示倍率','#selectionMethod':'選択方法','#fillMode':'塗り方','#studioSettings':'設定','#fileActionsOpen':'作品','button[aria-label^="変形の方法 "]':'変形の方法','#addLayerPage':'追加','#ihStart':'新しい作品'}
def entry(v,m):
 seq=route(v,m)
 labels=[]
 for n,a in enumerate(seq):
  d=json.loads(path(m,seq[:n+1]).with_suffix('.json').read_text())
  assert d['hit'] and not d['disabled'] and seq[:n+1]==d['seq'],seq
  label=short.get(a,d['label'])
  if n<2 or (seq[0]=='#studioSettings' and seq[1]=='#commandSearchOpen' and n==2):
   labels.append(label)
 return ' → '.join(labels)
titles={8:'塗った部分を選んで動かす',24:'筆跡見本で描き味を試す',37:'書き出す前に印刷色を確認する',137:'細部を描いて全体を確かめる',158:'よく使う操作を入れ替える',159:'道具の配置を保存する',170:'元の作品を残して復元する',171:'変更した版を別名で残す',182:'別の作品でも表示操作を繰り返す',189:'似た色をまとめて選ぶ',190:'明暗を生かして配色を比べる',191:'小さなごみを見つける'}
records=[]
for ref,(title,cat,priority) in catalog.items():
 i=int(ref[-3:])
 if i in pilots:continue
 v=rows[str(i)]
 title=titles.get(i,title)
 w=entry(v,0);m=entry(v,1)
 steps=[x.strip()+'。' for x in v[1].split('。') if x.strip()]
 records.append([ref,v[0],title,cat,w,m if w!=m else '',steps,2 if priority=='高' else 1])
print('[\n'+',\n'.join(' '+json.dumps(r,ensure_ascii=False,separators=(',',':')) for r in records)+'\n]')
