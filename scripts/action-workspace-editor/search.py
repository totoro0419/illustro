"""Generate only the compact search vocabulary. Commands stay in the editor."""
import csv,json,re,collections
from pathlib import Path
root=Path(__file__).resolve().parents[2]
docs=root/'docs/action-workspace'
def rows(p):
    return list(csv.reader((docs/p).open(encoding='utf-8-sig')))[1:]
features={r[0]:r[2] for r in rows('features.csv')}
brushes=['foundation-'+x for x in 'g-pen round-pen technical marker pencil hard-eraser soft-eraser'.split()]
brushes+=['illustro-'+x+'-v1' for x in 'fine-liner soft-pencil opaque-marker airbrush'.split()]
effects={fid:'filter:'+key for key,fid in re.findall(r"(\w+):\s*\{id:'(FX-\d+)'",(root/'apps/editor/src/effects/rasterSettings.ts').read_text())}
assert len(effects)==36,len(effects)
group=dict(CAN='studio:document',INP='workspace:workspace',BRU='workspace:brush',WET='smudge',
    COL='workspace:color',FIL='smartFill',LIN='smartFill',LAY='layer',SEL='selection',
    TRN='transform',VEC='studio:vector',GUI='studio:rulers',GRA='studio:gradient',FX='rasterEffects',
    NDE='layer',REF='workspace:reference',HIS='workspace:history',SAV='home',IO='studio:export',
    AST='workspace:assets',AUT='workspace:automation',UI='workspace:workspace',GST='workspace:workspace',
    DEV='deviceCapabilities',REC='workTimeline',A11='editorAccessibility',AI='imageAssist',
    CLP='studio:clipboard',PIX='pixelPen')
specific={
 'new':'CAN-001','workspace:navigator':'CAN-002 CAN-003 CAN-004 CAN-008',
 'canvasResizeStart':'CAN-005','imageResizeStart':'CAN-006','home':'CAN-007 UI-008','documentInfoOpen':'CAN-009',
 'studio:test':'WET-006','workspace:reference':'REF-005','eyedropper':'COL-003','studio:document':'COL-006 COL-007 COL-010','studio:proof':'COL-008',
 'colorTemperatureAdjustment':'COL-009','studio:pick':'LAY-010','layerBatchToggle':'LAY-003',
 'studio:text':'VEC-005 VEC-006 VEC-007','studio:shapes':'GUI-004','studio:presets':'GUI-007','strokeCorrection':'GUI-005',
 'gradientMap':'GRA-004','colorAdjustment':'FX-001 FX-002','repair:heal':'FX-007',
 'layerBlendMode':'NDE-001 NDE-002','rasterEffects':'NDE-003','studio:links':'NDE-004',
 'open':'IO-001','save':'SAV-003','recover':'SAV-005','quickControllerOpen':'UI-004',
 'studio:batch':'AUT-004','studio:workTime':'REC-004','c04FocusToggle':'UI-007','transform':'PIX-002','studio:history':'HIS-005',
}
override={fid:cmd for cmd,ids in specific.items() for fid in ids.split()}
direct={377:'studio:rulers',378:'studio:rulers',427:'studio:shapes',839:'studio:stroke',818:'c06ImportImage',
    811:'studio:works',812:'studio:works',813:'studio:works',814:'studio:protection',816:'studio:protection',817:'studio:protection',
    776:'c04FullscreenToggle',644:'cropStart',646:'cropStart',649:'restoreCropOutside',610:'c06CopySelection',611:'c06CopyLayer',613:'c06CopyMerged',614:'c06CopyMergedSelection',615:'c06Paste',616:'c06PasteInPlace',618:'c06SystemCopy',805:'studio:all',806:'studio:invert',807:'selectionClear',808:'undo',825:'home'}
index=collections.defaultdict(list)
for row in rows('stage5/routes.csv'):
    cap,fid=row[:2]
    if row[3]=='承認廃止':continue
    i=int(cap[4:])
    if i<=11:cmd='brush:'+brushes[i-1]
    elif 46<=i<=70:cmd='blend:'+row[6]
    else:cmd=direct.get(i) or effects.get(fid) or override.get(fid) or group[fid.split('-')[0]]
    index[cmd].append([cap,fid,features[fid],row[5]])
assert sum(map(len,index.values()))==922
target=root/'apps/editor/src/ui/searchVocabulary.json'
target.write_text('{\n'+',\n'.join('  '+json.dumps(k)+': '+json.dumps(' '.join(dict.fromkeys(w for r in value for w in r)),ensure_ascii=False) for k,value in index.items())+'\n}\n')
print(len(index),'destinations')
