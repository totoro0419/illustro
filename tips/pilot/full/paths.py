"""The old MP4 recorder has its own routes. Apply current editor changes here."""
from capture import read,route

def current(i,seq):
    if '#fillMode' in seq:
        prefix=seq[:seq.index('#fillMode')]
        if i in (6,8):return prefix+['#fillChoices [data-command=auto]']
        settings=prefix+['#fillSettings']
        if i in (7,39,40,41):return settings
        return settings+['[aria-label="線画の解析・塗りの詳細"]']
    if '.raster-effects > summary' in seq:
        return seq[:seq.index('.raster-effects > summary')]+[seq[-1]]
    if i in (69,70,74):
        return seq[:seq.index('#selectionMethod')]+['[data-quick-shape='+('lasso' if i==69 else 'ellipse')+']']
    if i in (104,190):
        return seq[:seq.index('#studioEffects')+1]+['#studioContext [data-command=gradientMap]']
    return seq

def groups():
    source={int(i):(g,v) for g in ('early','mid','fx','late') for i,v in read(g).items()}
    for i,ref,n in [(2,151,3),(3,4,2),(6,8,3),(59,60,3),(110,121,5),(123,121,5)]:
        v=source[ref][1]
        w,m=[route(v,c)[:n] for c in (False,True)]
        if i==2:w=['#studioPick']
        if i==123:w[-1]=m[-1]='レンズぼかし'
        source[i]=('pilots',[None,None,w,m])
    assert len(source)==154
    return {i:(g,[None,None,current(i,route(v,False)),current(i,route(v,True))]) for i,(g,v) in source.items()}
