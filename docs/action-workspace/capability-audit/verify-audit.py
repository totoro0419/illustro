"""Structural and source evidence checks; never substitute these for semantic parity."""
from pathlib import Path
from collections import Counter
import csv,json,re,subprocess
here=Path(__file__).resolve().parent
root=here.parents[2]
doc=here.parent
def rows(p):
    with p.open(encoding='utf-8-sig',newline='') as f:return list(csv.reader(f))[1:]
def check(ok,msg):
    if not ok:raise AssertionError(msg)
features=rows(doc/'features.csv')
caps=rows(here/'02-CAPABILITIES.csv')
findings=rows(here/'03-FINDINGS.csv')
routes=rows(here/'06-FEATURE-ROUTES.csv')
coverage=json.loads((here/'04-COVERAGE.json').read_text())
feature_ids={x[0] for x in features}
cap_ids={x[0] for x in caps}
issue_ids={x[0] for x in findings}
check(len(features)==len(feature_ids)==247,'feature IDs')
check(len(cap_ids)==len(caps) and len(issue_ids)==len(findings),'unique IDs')
check(all(len(x)==15 and x[1] in feature_ids and x[10] in {'維持','改善・統合','簡略化','設計のみ','欠落','未確認'} and (not x[14] or x[14] in issue_ids) for x in caps),'capability row validity')
check(all(len(x)==9 and x[2] and set(x[2].split(';'))<=cap_ids for x in findings),'finding references')
by_issue={x[0]:set(x[2].split(';')) for x in findings}
check(all(not x[14] or x[0] in by_issue[x[14]] for x in caps),'reverse issue references')
check(set(x[0] for x in routes)==feature_ids and len(routes)==247,'feature routes')
check(all(int(x[7])==len(set(filter(None,x[8].split(';')))) and set(filter(None,x[8].split(';')))<=cap_ids for x in routes),'route links')
check(all(int(x[7])>0 for x in routes if x[1] in {'範囲内','限定'}),'in-scope feature has no evidence row')
check(coverage['reviewed_capabilities']['total']==len(caps),'capability total')
check(coverage['reviewed_capabilities']['by_status']==dict(Counter(x[10] for x in caps)),'status counts')
check(coverage['findings']['total']==len(findings),'finding total')
check(coverage['findings']['by_severity']==dict(Counter(x[6] for x in findings)),'severity counts')
check(len(rows(doc/'controls.csv'))==1474,'control samples')
sites=rows(doc/'sites.csv')
check(len(sites)==567,'dynamic sites')
old=coverage['baseline']['old']
cache={}
for path,line,ordinal,kind,excerpt,dest in sites:
    if path not in cache:
        cache[path]=subprocess.check_output(['git','show',f'{old}:apps/editor/src/{path}'],cwd=root,text=True).splitlines()
    actual=cache[path][int(line)-1]
    check(kind in actual, f'{path}:{line}:{kind} not present')
check(len(cache)==52,'source file coverage')
h=(root/'prototypes/action-workspace/index.html').read_text()
idx=json.loads(re.search(r'^const index3=(\[.*\]);$',h,re.M).group(1))
check(len(idx)==len({x[0] for x in idx})==247 and {x[0] for x in idx}==feature_ids,'prototype catalog')
check(sum(bool(x[6]) for x in idx)==114,'connected-route count')
print(json.dumps({'structural_checks':'passed','feature_ids':len(feature_ids),'capability_rows':len(caps),'finding_rows':len(findings),'source_files':len(cache),'source_sites':len(sites),'control_samples':1474,'semantic_parity':'not established','physical_input':'not exercised'},ensure_ascii=False))
