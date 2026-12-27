"""Compile verified semantic routes and small control samples. Run in tips/pilot."""
from capture import read,route,path,Path,json,os,capture
from subprocess import run
dest=Path(os.getenv('TIPS_DIR','../../../app/apps/editor/src/ui/tips'))
groups={int(i):(g,v) for g in ('early','mid','fx','late') for i,v in read(g).items()}
for i,ref,n in [(2,151,3),(3,4,2),(6,8,3),(59,60,3),(110,121,5),(123,121,5)]:
    v=groups[ref][1]
    w,m=[route(v,c)[:n] for c in (False,True)]
    if i==2:w=['#studioPick']
    if i==123:w[-1]=m[-1]='レンズぼかし'
    groups[i]=('pilots',[None,None,w,m])
assert len(groups)==154
def extra():
    exec(Path('base.py').read_text(),globals())
    for m in [False,True]:
        p=page(1.5)
        if m:p.set_viewport_size(dict(width=390,height=830));p.wait_for_timeout(430)
        seq=route(groups[123][1],m)
        for j in range(len(seq)):capture(p,m,seq[:j+1],j<len(seq)-1)
        if not m:
            p.close();p=page(1.5);capture(p,m,['#studioPick'],False)
        p.close()
    b.close()
names={'#studioLayerTarget':'レイヤー','#handTools':'道具','#studioBrush':'ブラシ一覧','#studioColor':'描画色','#viewActionsOpen':'表示倍率','#studioSettings':'設定','#fileActionsOpen':'作品','#brushFlow':'流量','#brushStabilization':'手ぶれ補正','#ihStart':'新しい作品','#fillMode':'塗り方','#layerBlendMode':'合成モード'}
if os.getenv('EXTRA'):extra()
data={}
for variant in ('wide','phone','side'):
    compact=variant!='wide'
    refs={};clips=[];routes={}
    for i,(group,v) in sorted(groups.items()):
        seq=route(v,compact)
        ids=[]
        for j,a in enumerate(seq):
            chain=tuple(seq[:j+1])
            if chain not in refs:
                f=path(compact,chain)
                if variant=='side':
                    alt=Path('art/landscape')/f.name
                    if not alt.with_suffix('.json').exists():
                        raise FileNotFoundError(alt)
                    else:f=alt
                d=json.loads(f.with_suffix('.json').read_text())
                assert d['hit'] and not d['disabled'] and d['seq']==list(chain),d
                refs[chain]=len(clips)
                clips.append([a,names.get(a,d['label']),d['rect'],str(f)+'.png'])
            ids.append(refs[chain])
        routes[i]=[group,ids]
    data[variant]={'routes':routes,'clips':clips}
run(['node','full/packControls.cjs',str(dest)],input=json.dumps(data).encode(),check=True)
