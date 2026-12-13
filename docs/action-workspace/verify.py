"""Run from any location in an R2 checkout. --write-sites refreshes the source-site appendix."""
from pathlib import Path
from collections import Counter
import csv, json, re, subprocess, sys
doc=Path(__file__).resolve().parent
base=doc.parents[1]
src=base/'apps/editor/src'
def read(f):
 with (doc/f).open(encoding='utf-8-sig') as h:return list(csv.reader(h))[1:]
def check(value,text):
 if not value:raise ValueError(text)
rows=json.loads((doc.parent/'detailed-design/FEATURE_CONTRACT_CROSSWALK_247.json').read_text())['rows']
plan=json.loads((doc.parent/'product-planning/features.json').read_text())
target=read('features.csv')
check(Counter(r[0] for r in target)==Counter(r['id'] for r in rows)==Counter(r['id'] for r in plan),'Missing/duplicate feature')
check(len(target)==len(set(r[0] for r in target))==247,'Number of features')
lookup={r[0]:r for r in target}
for r in rows:
 t=lookup[r['id']]
 check(t[1]==dict(included='範囲内',included_limited='限定',deferred='保留',excluded_suite='対象外')[r['scope']],r['id'])
 check(t[2]==r['name'] and t[7]==r['parameters'] and t[4] and t[5],r['id'])
 if t[12]!='予約':
  for p in t[12].split(' / '):check((src/p).is_file(),p)
print('Catalog',dict(Counter(t[1] for t in target)))
controls=read('controls.csv')
check(len(controls)==len({x[0] for x in controls})==1474 and all(x[3] and x[-1] for x in controls),'Unrouted controls')
print('Initial controls',dict(Counter(t[4] for t in controls)))
# Evaluate the trusted local R2 constant declarations using Node's built-in TypeScript support.
code=(src/'effects/rasterSettings.ts').read_text()
defs=code[code.index('export type Parameter='):code.index('export type RasterEffect=')]
effects=json.loads(subprocess.check_output(['node','--input-type=module-typescript','--experimental-strip-types','-'],input=defs+'\nconsole.log(JSON.stringify(rasterEffects))',text=True))
params=read('effects.csv')
expected=[[e['id'],key,e['label'],str(j+1),p['label'],str(p['min']),str(p['max']),str(p['step']),str(p['initial'])] for key,e in effects.items() for j,p in enumerate(e['parameters'])]
check(all(r[-1] for r in params) and [r[:-1] for r in params]==expected,'Mismatch in an effect setting')
check(set(e['id'] for e in effects.values())=={f'FX-{i}' for i in range(101,137)},'Missing effect')
print('Effects',len(effects),'parameters',len(expected))
areas={
 'artwork/gradientMap':'整える→階調','artwork/presets':'形を作る→見本','artwork/ruler':'描く→定規','artwork/shapeGradient':'形を作る→色の流れ','artwork/strokeCorrection':'描く→この一筆','artwork/symmetryPanel':'描く→対称','artwork/textPanel':'形を作る→文字','artwork/tools':'各呼出元の帯→数値・選択肢','artwork/vectorPanel':'形を作る→線と点',
 'assets/assetPanel':'資料→素材','assets/linkedImages':'レイヤー→出所','assets/referenceBoard':'資料→画像','assist/panel':'整える→候補','brushDynamicsEditor':'描く→筆跡→入力との連動',
 'color/gamutPicker':'色→色域','color/harmony':'色→調和','color/panel':'色→数値とパレット','color/referenceSampler':'資料→採色',
 'effects/adjustmentPanel':'整える→調整層','effects/rasterPanel':'整える→効果の重なり','effects/toneCurvePanel':'整える→トーンカーブ',
 'export/exchangePanel':'書き出す→他アプリへ','export/batchExport':'書き出す→複数作品','export/icc':'書き出す→色の扱い','export/layerBatch':'書き出す→対象レイヤー',
 'fill/panel':'塗る→面と境界','inputFreezeTrace':'設定→入力→診断','main':'呼出対象の帯（controls.csv の同じ対象へ）','recording/timeline':'作品名→制作記録',
 'selection/clipboardPanel':'囲む→渡す','selection/panel':'囲む→境界','transform/imageLinkPanel':'レイヤー→出所','transform/layoutPanel':'レイヤー→そろえる','transform/panel':'囲む→動かす',
 'ui/accessibility':'設定→見やすさ','ui/appDialogs':'呼び出した操作の確認欄','ui/commandPalette':'手元の6枠→操作を探す','ui/deviceCapabilities':'設定→端末','ui/gestureShortcuts':'設定→指の割当て','ui/homeShell':'作品名→作品一覧・新規','ui/inputDeviceProfiles':'設定→機器別入力','ui/inputDiagnostics':'設定→入力確認','ui/language':'設定→言語','ui/layerBlendDialog':'レイヤー→合成','ui/shell':'controls.csv の既存IDと対象で分配','ui/shortcutSettings':'設定→キー割当て','ui/simpleMacros':'履歴→操作セット','ui/toolbarSettings':'設定→操作の並び','ui/workspaceControls':'設定→配置','ui/workspaceProfiles':'設定→配置の持ち運び',
 'wet/pad':'描く→試し紙','wet/panel':'描く→絵の具'}
site=re.compile(r"""createElement\(['"](?:input|select|textarea)['"]|<(?:input|select|textarea)\b|\b(?:numberField|selectField|labelledField|makeLabel|brushLabel)\(""")
entries=[]
for f in sorted(src.rglob('*.ts')):
 if f.name.endswith(('.test.ts','.d.ts')):continue
 path=f.relative_to(src).as_posix()
 for num,line in enumerate(f.read_text().splitlines(),1):
  for i,m in enumerate(site.finditer(line),1):
   route=areas.get(path[:-3])
   check(route,path)
   sample=line[max(0,m.start()-30):m.end()+95].strip()
   if path=='main.ts':
    route={799:'レイヤー→グループの移動先',864:'描き先名→重なり候補',978:'レイヤー→グループ合成範囲',1365:'レイヤー→名前',2399:'履歴→名前とメモ',2560:'履歴→保持回数',2621:'履歴→比較と復元',2627:'履歴→部分復元の元',3732:'作品名→読込→色の指定',4005:'書き出す→位置情報',4480:'診断専用→検査結果',4499:'診断専用→画質と検査結果',4502:'診断専用→検査結果',6351:'設定→端末→動作計測'}[num]
   if sample.startswith(('=','+','-','@')):sample="'"+sample
   entries.append([path,str(num),str(i),m.group(),sample,route])
if '--write-sites' in sys.argv:
 with (doc/'sites.csv').open('w',encoding='utf-8-sig',newline='') as f:
  w=csv.writer(f,lineterminator='\n');w.writerow(['実装ファイル','行','行内順','検出した書き方','該当部の抜粋','受け渡し先']);w.writerows(entries)
check(entries==read('sites.csv'),'Source sites changed. Review before refreshing')
print('Source matches',len(entries),'files',len(set(r[0] for r in entries)))

# One primary creative situation per contract. Keep all routes and fallback controls.
scenes=(doc/'flows.md').read_text()
catalog=(doc/'catalog.md').read_text()
entries=re.findall(r'^### (F\d+)　(.+)\n\n(.+?)\n\n- \*\*守る条件\*\*　(.+?)\n- \*\*試作\*\*　(.+?)\n- \*\*対応\*\*　(.+)$',scenes,re.M)
seen=[]
for code,title,interaction,guard,trial,ids in entries:
 check(f'<a id="{code.lower()}"></a>' in scenes,code)
 for feature in ids.split('、'):
  seen.append(feature)
  check(lookup[feature][14:]==[code,title],feature)
  links=[line for line in catalog.splitlines() if line.startswith('| '+feature+' |')]
  check(len(links)==1 and f'(flows.md#{code.lower()})' in links[0],feature)
check(Counter(seen)==Counter(lookup.keys()),'Unmapped or repeated scenario')
print('Situations',len(entries),'contracts',len(seen))
# The prototype embeds the original paths and shared palette, not an external font or icon script.
html=(base/'prototypes/action-workspace/index.html').read_text()
icons=json.loads(re.search(r'const icons=(\{.*\});',html)[1])
motifs=dict(re.findall(r"^  (\w+):'([^']+)'",(src/'ui/icons.ts').read_text(),re.M))
aliases={'brush':'brush','eraser':'eraser','paint-bucket':'smartFill','lasso':'selectLasso','shapes':'shape','sliders-horizontal':'effects','undo-2':'undo','redo-2':'redo','save':'save','download':'export','settings-2':'settings','layers':'layers','pipette':'eyedropper','images':'reference','ruler':'guide','color':'color','history':'history','mouse-pointer-2':'selection','flipH':'flipH'}
for target,source in aliases.items():check(icons[target]==motifs[source],target)
palette=re.findall(r':root\s*\{([^}]+)\}',(src/'ui/aurora.css').read_text())[:2]
check(len(palette)==2 and all(block.strip() in html for block in palette),'R2 theme mismatch')
print('R2 themes',len(palette),'key pictograms',len(aliases))

# Stage 3 search is built into the offline HTML. Keep labels, capability status,
# routes and the complete numeric effect catalogue in sync with R2.
index=json.loads(re.search(r'^const index3=(\[.*\]);$',html,re.M)[1])
check(Counter(r[0] for r in index)==Counter(lookup.keys()),'Trial menu IDs')
for ident,label,purpose,operation,settings,scope,route in index:
 row=lookup[ident]
 check([label,purpose,operation,scope]==[row[2],row[3],row[5],row[1]] and settings.startswith(row[7]),ident)
 if scope!='範囲内':check(not route,ident)
by_id={r[0]:r for r in index}
for definition in effects.values():
 ident=definition['id']
 check(by_id[ident][-1]==ident and ident in html,ident)
for ident,_,_,_,label,lo,hi,step,initial,_ in params:
 check(f'{label}　{lo}〜{hi}（刻み {step}、初期 {initial}）' in by_id[ident][4],ident)
print('Trial search',len(index),'related actions',sum(bool(r[-1]) for r in index))
