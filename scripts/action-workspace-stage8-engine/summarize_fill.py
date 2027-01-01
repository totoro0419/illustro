"""Reduce PROFILE=1 browser.py output without mixing input drags, late frames or old Undo."""
import json, statistics, sys
from pathlib import Path
names=['before','after','denseBefore2','denseAfter','prepared','immediate']
def read(path):
    costs={}
    sample={}
    count=0
    active=None
    for line in path.read_text().splitlines():
        if line.startswith('API '):
            _,name,values=line.split(' ',2)
            costs=json.loads(values)
            continue
        if line.startswith('peak_child_rss_mib'):
            assert all(k in sample for k in ('tap','cross','loop','loop-undo','loop-redo'))
            sample['child_rss_mib']=float(line.split()[-1])
            yield sample
            sample={}
            continue
        if not line.startswith('{'):continue
        row=json.loads(line)
        op=row['name']
        if op in ('tap','cross','loop'):active=op
        elif op in ('undo','redo'):op=active+'-'+op
        elif op=='twoContoursWith700msWait':op='brushIncludingWait'
        else:continue
        if op in sample:continue
        values={'elapsed':row['ms']}
        for key,stat in costs.items():
            if key in ('historyReady','stampRuns','cumulativeEdgeHits','rpc layerThumbnail','installedUp','installedDown','fill-visible-layerUp','fill-visible-layerDown','fill-visible-framesUp','fill-visible-framesDown','patchSentUp','patchTiles','fill mask','fill classify','fill color','fill-stage-and-commit','fill-paint','rpc restore','rpc prepareHistory','worker live-fill','send fill','send prepare-lines','index','worker prepare-lines','rpc read','rpc tiles','worker fill','rpc waitStroke','revision since pointerup'):
                values[key]=round(stat['ms'],2)
                if stat['count']!=1:values[key+' Count']=stat['count']
        sample[op]=values
    assert not sample,'incomplete sample'
def summarize(rows):
    result={}
    for key in rows[0]:
        if key=='child_rss_mib':result[key]=[statistics.median(r[key] for r in rows),max(r[key] for r in rows)]
        else:
            summary={}
            for field in ('elapsed','installedUp','installedDown','fill-visible-framesUp','fill-visible-layerUp','fill-stage-and-commit','fill-paint','rpc restore','rpc waitStroke'):
                if not all(field in r[key] for r in rows):continue
                data=[r[key][field] for r in rows]
                summary[field]=[round(statistics.median(data),2),max(data)]
            result[key]=summary
    return result
if __name__=='__main__':
    root=Path(sys.argv[1])
    for name in names:
        path=root/name
        if not path.exists():continue
        rows=list(read(path))
        if not rows:continue
        report=dict(case=name,trials=rows,median_max=summarize(rows))
        print(json.dumps(report,ensure_ascii=False,separators=(',',':')))
