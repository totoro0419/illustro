"""Summarize sequential browser.py logs and compare.ts results without mixing trials."""
import json, statistics, sys
from pathlib import Path

def kernel(path):
    check, *runs = [json.loads(s) for s in Path(path).read_text().splitlines()]
    assert len(check['hashes']) == 83 and check['settings'] == 155
    assert len(runs) == 12
    return check, runs

def browser(path):
    values = {}
    def add(k, n):
        values.setdefault(k, []).append(round(n, 2))
    for line in Path(path).read_text().splitlines():
        if line.startswith('API '):
            _, op, args = line.split(' ', 2)
            if op not in ('tap','cross','loop','undo','redo'):
                continue
            profile = json.loads(args)
            for name in ('installedUp','historyReady','fill-stage-and-commit','fill-visible-layerUp',
                         'fill-visible-framesUp','patchSentUp','revision since pointerup','rpc restore','patchTiles','displaySwap','preparedStamp','pictureUp','twoFramesUp'):
                if profile.get(name, {}).get('count') == 1:
                    add(op+' '+name, profile[name]['ms'])
        if line.startswith('ink ['):
            for k, n in json.loads(line[4:]):
                add(k, n)
        if line.startswith('navigation '):
            frames = json.loads(line[11:])
            add('fps', 1000 * len(frames) / sum(frames))
            add('maxFrameMs', max(frames))
        if line.startswith('peak_child_rss_mib '):
            add('rssMiB', float(line.split()[1]))
    assert 'rssMiB' in values and all(k+' installedUp' in values for k in ('tap','cross','loop'))
    return values

def series(runs, logs):
    samples = {}
    for run in runs:
        for k in ('ms','switchMs','snapshotMs','bytes','blocks'):
            if k in run:
                samples.setdefault(run['name']+' '+k, []).append(round(run[k], 4))
    for path in logs:
        for k, v in browser(path).items():
            samples.setdefault(k, []).extend(v)
    return {k:dict(median=round(statistics.median(v),4),maximum=max(v),samples=v)
            for k,v in samples.items()}

if __name__ == '__main__':
    # old.jsonl new.jsonl stack.json old1.log old2.log old3.log new1.log new2.log new3.log
    old, new = map(kernel,sys.argv[1:3])
    assert old[0] == new[0]
    for a,b in zip(old[1],new[1]):
        assert (a['name'],a['trial'],a.get('hash')) == (b['name'],b['trial'],b.get('hash'))
    stack = json.loads(Path(sys.argv[3]).read_text())
    assert len(stack)==9 and all(r['on']['hash']==r['off']['hash'] for r in stack)
    logs = sys.argv[4:]
    assert len(logs)==6
    print(json.dumps(dict(matches=old[0],denseDigests={r['name']:r['hash'] for r in new[1] if 'hash' in r},
        stage8=series(old[1],logs[:3]),unified=series(new[1],logs[3:]),composite=stack),indent=2))
