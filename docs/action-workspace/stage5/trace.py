"""Rebuild with --write, otherwise compare the published design with the pinned audit."""
import csv, io, json, re, subprocess, sys
from collections import Counter
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parents[2]
audit = "a783d06dd5a38827e64a72df26d022e037634280"
def read(name):
    if name.startswith('0') or name.startswith('12-'):
        return subprocess.check_output(['git','show',f'{audit}:docs/action-workspace/capability-audit/{name}'],cwd=root).decode('utf-8-sig')
    return (here/name).read_text(encoding="utf-8-sig")
def rows(name):
    return list(csv.reader(io.StringIO(read(name))))[1:]
def indexed(name, count):
    data=rows(name)
    assert len(data)==len({x[0] for x in data})==count,name
    return {x[0]:x for x in data}

assert json.loads(read('04-COVERAGE.json'))['baseline']['design'].startswith('b40c102')
caps=indexed('02-CAPABILITIES.csv',924)
dec=indexed('12-DECISIONS.csv',924)
issues=indexed('issues.csv',82)
original=indexed('03-FINDINGS.csv',82)
features=indexed('../features.csv',247)
effects=rows('../effects.csv')
assert len(effects)==155 and issues.keys()==original.keys()
assert caps.keys()==dec.keys() and Counter(c[10] for c in caps.values())=={'維持':211,'改善・統合':2,'簡略化':120,'設計のみ':137,'欠落':454}
pairs=Counter((c,g) for g,line in original.items() for c in line[2].split(';'))
assert pairs==Counter((c,x[14]) for c,x in caps.items() if x[14]) and len(pairs)==693
for key,row in issues.items():
    assert len(row)==7 and all(row) and key==row[0]
    for path in re.findall(r'[\w/.-]+\.(?:ts|mjs)\b',row[3]):
        base=root if path.startswith('packages/') else root/'apps/editor/src'
        assert (base/path).is_file() or any((base/d/path).is_file() for d in re.findall(r'([\w/-]+)/[\w.-]+\.ts',row[3])),(key,path)

# Special targets and entry points not associated with a gap.
fixed={
117:'廃止承認→クラシックは表示しない',118:'色→オービット→輪と菱形',119:'廃止承認→方式切替を外し旧設定はオービット表示',
784:'囲む→動かす→補間／書き出し→画像→最近傍',785:'ホーム→新しい作品→寸法',786:'ホーム→新しい作品→寸法',787:'ホーム→新しい作品→背景',
790:'設定→入力→指とペン→役割',791:'描く→接触中断時に仮線を破棄',792:'設定→入力→カーソル',793:'描く→一筆→同時に届いた点列を時刻順処理',
794:'文字入力→変換中は操作キーを保留',795:'囲む→定規を使用→選択内に描く',796:'履歴→一筆→使用した筆と版',797:'消す→筆／一時消し→連動',
799:'整える→色温度と色かぶり→画像か調整層',800:'レイヤー→対象行の上に追加→新しい行を選択',802:'レイヤー→行の目',803:'レイヤー→下部の不透明度',804:'絵から指定→重なり候補→層を選択',
805:'囲む→全選択',807:'囲む→解除',809:'履歴→時点を指して比較',811:'ホーム→作品一覧→検索条件',812:'ホーム→作品一覧→星',813:'ホーム→作品一覧→複数→ごみ箱',
814:'作品名→保護状態→自動保護',817:'作品名→保護状態→端末に保存',818:'作品名→画像を置く→貼付か新規層',819:'作品名→書き出し→画像→形式',820:'素材→種類→配置先',821:'素材→端末の素材庫',
822:'設定→外観→明暗',823:'制作画面→操作帯の対象名→変更',824:'全機能→IDを入力→対象の操作へ',825:'ホーム→新しい作品／作品一覧',826:'制作画面→道具を押す／設定→入力→キー',
827:'制作画面→ペンで描く・二指で表示移動',828:'制作画面→下端の色か層→一時パネル→閉じる',829:'制作画面→幅変更時に対象と値を保ち再配置',830:'制作画面→Tabで操作帯へ→Enterで選択→Escで戻る',
831:'設定→補助→端末内処理と送信なしを表示',832:'資料→ボード→一時的に隠す',833:'資料→画像を指す→採色→履歴の出典',
}
sub={}
def group(start,end,label):
    for i in range(start,end+1):
        assert i not in sub
        sub[i]=label
for start,end,label in [
 (12,14,'基本'),(15,20,'補正'),(21,26,'筆先'),(27,31,'紙'),(32,35,'間隔と入り抜き'),(36,39,'入力曲線'),(40,41,'散布'),
 (79,80,'保護'),(81,92,'マスク'),(93,94,'保護'),(95,97,'結合'),(98,101,'絞込'),(102,107,'表示案'),
 (115,116,'固定'),(120,123,'数値'),(334,342,'自動'),(343,347,'選択ブラシ'),(348,348,'枠だけ'),(349,355,'拘束と吸着'),(356,359,'変形点と原画'),
 (374,376,'透視'),(394,402,'点編集'),(403,405,'演算'),(418,420,'文字範囲'),(421,422,'書体'),(445,450,'色点'),
 (483,489,'形式'),(493,495,'色と解像度'),(496,498,'付帯情報'),(532,539,'時間軸と出力'),
 (564,570,'ボタン'),(593,595,'知覚色'),(596,602,'マスク'),(610,614,'コピー元'),(615,617,'配置'),(632,636,'範囲の補助'),(637,640,'配色候補'),(641,643,'ごみ取り'),
 (663,664,'履歴と前後色'),(665,671,'パレット'),(688,690,'境界編集'),(691,699,'隙間候補'),(709,712,'再使用'),(713,716,'境界'),
 (720,727,'方式'),(728,731,'補間'),(744,749,'明るさで指定'),(756,758,'履歴ブラシ'),(782,783,'画素'),(840,841,'基本'),(842,845,'入力と表示'),
 (846,846,'紙'),(847,850,'入力曲線'),(851,852,'入力と表示'),(854,856,'グリッド'),(858,861,'付帯情報'),(865,867,'形'),(868,876,'整列'),(877,879,'複数層'),(880,884,'表示変換'),
 (885,894,'点と区間'),(895,897,'交点と演算元'),(898,900,'文字範囲'),(901,901,'書体'),(902,904,'比較')]:
    group(start,end,label)
# When an issue covers multiple entry points, choose a primary path per item.
for first,last,destination in [
 (1,5,'描く→筆'),(6,7,'消す→筆'),(8,11,'描く→筆'),(42,45,'筆→管理'),
 (79,79,'レイヤー→対象行→クリッピング'),(95,107,'レイヤー'),
 (108,116,'レイヤー→効果'),(120,123,'色'),(328,331,'囲む→重ね方'),
 (332,332,'囲む→境界表示'),(333,333,'設定→入力→指→選択'),(334,347,'囲む'),
 (348,359,'囲む→動かす'),(360,379,'形を作る→定規'),(389,405,'形を作る→線と点'),
 (406,422,'形を作る→文字'),(453,467,'描く→画材'),(468,472,'整える→修復'),
 (473,477,'塗る→参照と塗り先→参照層'),(478,479,'塗る→参照と塗り先→出力先'),
 (632,636,'囲む'),(637,640,'色'),(641,643,'整える'),(663,671,'色'),
 (672,672,'作品名→色管理→RGB変換'),(673,676,'書き出し→印刷確認'),
 (709,716,'囲む→範囲の編集'),(717,718,'囲む→選択の履歴'),(719,719,'囲む→四角→寸法'),
 (772,772,'クイック→編集'),(773,773,'全機能→固定'),(774,774,'クイック→編集'),(775,775,'全機能→固定'),
 (776,776,'倍率→全画面'),(777,777,'集中表示→クイック'),(782,783,'描く'),(789,789,'作品名→切替'),
 (798,798,'作品名→色管理→精度'),(808,808,'上段→戻る・進む'),(810,810,'履歴→保持設定'),
 (815,815,'ホーム→復元→前の版'),(816,816,'作品名→保存→競合時の退避'),
 (835,837,'筆→管理'),(839,839,'この一筆→筆を取り出す'),
 (854,856,'倍率'),(865,867,'囲む'),(868,879,'囲む→動かす'),
 (885,897,'形を作る→線と点'),(898,901,'形を作る→文字'),(902,904,'レイヤー→効果')
]:
    for i in range(first,last+1):
        assert i not in fixed,i
        fixed[i]=destination
out=io.StringIO()
writer=csv.writer(out,lineterminator='\n')
status=indexed('routes.csv',924)
assert all(len(r)==11 and all(r[9:]) for r in status.values())
writer.writerow(['能力ID','機能ID','第4段階','対応','入口と操作面','操作・項目','値域・選択肢・処理条件（R2）','問題ID','参照実装・原根拠','本体状態','第6段階の根拠・確認範囲'])
for i in range(1,925):
    key=f'CAP-{i:04d}'
    row=caps[key]
    fid,label,spec,ref,gap=row[1],row[3],row[4],row[5],row[14]
    assert dec[key][1]==fid and dec[key][-1]==row[10] and fid in features
    route=fixed.get(i) or (issues[gap][1] if gap else '')
    if i in sub: route+='→'+sub[i]
    if 137<=i<=291:
        e=effects[i-137]
        assert e[0]==fid and e[4] in label,(key,e[4],label)
        route=e[9]+'→調整'
    if 292<=i<=327 or i>=916:
        route=('レイヤー→不透明度ロック→' if i>=916 else '')+next((e[9] for e in effects if e[0]==fid),'整える→'+features[fid][2])+'→比較・適用'
    if i in (117,119):
        action='承認廃止'
        spec='色値・履歴・パレットは保持'
    elif dec[key][8]=='試作未接続・個別設計不足': action='候補に経路指定'
    elif row[10] in ('維持','改善・統合'): action='経路維持'
    else: action='統合設計'
    sources=re.findall(r'[\w/.-]+\.(?:ts|mjs)\b',ref)
    assert sources and all((root/path).is_file() for path in sources),(key,sources)
    assert route and label and ref and spec,(i,route,spec)
    writer.writerow([key,fid,row[10],action,route,label,spec,gap,ref,*status[key][9:]])
target=here/'routes.csv'
if '--write' in sys.argv: target.write_text(out.getvalue(),encoding='utf-8-sig')
assert read('routes.csv')==out.getvalue()
assigned=[]
for line in read('implementation.md').splitlines():
    if not re.match(r'^\|[A-E]　',line):continue
    for interval in line.split('|')[2].split('・'):
        ends=interval.split('〜')
        assigned.extend(range(int(ends[0]),int(ends[-1])+1))
assert sorted(assigned)==list(range(1,83)),Counter(assigned)
counts=Counter(r[3] for r in rows('routes.csv'))
assert counts=={'候補に経路指定':452,'統合設計':257,'経路維持':213,'承認廃止':2}
assert {k for k,r in status.items() if r[9]=='承認済み廃止'}=={'CAP-0117','CAP-0119'}
print(Counter(r[9] for r in status.values()),Counter(r[5] for r in issues.values()))
print('924 unique capabilities / 82 issues / 693 links, 231 standalone / 2 approved retirements')
