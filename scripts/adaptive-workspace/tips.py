"""python scripts/adaptive-workspace/tips.py BASE_URL [--all] [--offline] [--artwork]
Requires Playwright Chromium. Uses a fresh profile and never opens a document.
"""
import json,os,sys
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[2]/'apps/editor/src/ui/tips'
url=sys.argv[1]
offline='--offline' in sys.argv
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
        proxy={'server':os.environ['TIPS_PROXY']} if os.getenv('TIPS_PROXY') else None,
        args=['--disable-dev-shm-usage']+([] if os.getenv('TIPS_PROXY') else ['--no-proxy-server']))
    page=browser.new_page(has_touch=True,locale='ja-JP',viewport={'width':1300,'height':880},
        reduced_motion='reduce',ignore_https_errors=bool(os.getenv('TIPS_PROXY')),service_workers='allow' if offline else 'block')
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:errors.append(r.url) if '.mp4' in r.url else None)
    page.on('response',lambda r:errors.append((r.status,r.url)) if r.status>=400 else None)
    page.on('console',lambda m:print(m.text[:140],flush=True) if m.text.startswith('Tips ') else None)
    page.goto(url+'#feature/TIP-006',wait_until='domcontentloaded')
    page.wait_for_selector('.tip-stage canvas[data-tip="TIP-006"]')
    if offline:
        page.wait_for_function('!!navigator.serviceWorker.controller',timeout=90000)
        page.context.set_offline(True)
        page.reload(wait_until='domcontentloaded')
        page.wait_for_selector('.tip-stage canvas[data-tip="TIP-006"]')
    assert page.locator('video,.tip-controls input[type=number]').count()==0
    ids=page.locator('#ihTips button').evaluate_all('a=>a.map(b=>Number(b.dataset.tip.slice(4)))')
    assert len(ids)==len(set(ids))==154
    if '--artwork' in sys.argv:
        groups={k:v[0] for k,v in json.loads((root/'wide.json').read_text())['routes'].items()}
        # Only the test reads pixels. The player itself has no such dependency.
        result=page.evaluate("""async groups=>{
          const files=(await (await fetch('./offline-assets.json')).json()).assets;
          const modules={};
          for(const name of new Set(Object.values(groups))){
            const path=files.find(f=>f.startsWith('assets/'+name+'-')&&f.endsWith('.js'));
            if(!path)throw Error('Unknown module '+name);
            modules[name]=await import('./'+path);
          }
          const tile=document.createElement('canvas');tile.width=tile.height=64;
          const sample=tile.getContext('2d',{willReadFrequently:true});
          const proto=CanvasRenderingContext2D.prototype;
          const fillText=proto.fillText,strokeText=proto.strokeText;
          const unexpected=[];
          let id,count=0;
          const record=fn=>function(...args){
            if(this.canvas!==tile&&!this.canvas.isConnected&&id!==98&&id!==100)unexpected.push([id,args[0]]);
            return fn.apply(this,args);
          };
          for(const [key,group] of Object.entries(groups)){
            id=Number(key);
            const {prepare,artwork}=modules[group],paint=await prepare(id,false);
            let subject;
            try{
              proto.fillText=record(fillText);proto.strokeText=record(strokeText);
              subject=artwork(id,paint);
            }finally{proto.fillText=fillText;proto.strokeText=strokeText}
            if(!subject.width||!subject.height)throw Error('Missing artwork '+key);
            sample.fillStyle='white';sample.fillRect(0,0,64,64);
            sample.drawImage(subject,0,0,64,64);
            const colors=new Set(new Uint32Array(sample.getImageData(0,0,64,64).data.buffer));
            if(colors.size<2)throw Error('Blank paper '+key);
            if([3,4,5].includes(id))for(let j=0;j<=40;j++){
              const pt=subject.trace(j/40);
              if(pt.length!==2||!pt.every(x=>x>=0&&x<=1))throw Error('Stroke outside '+key);
            }
            count++;
          }
          return {count,unexpected};
        }""",groups)
        assert result['count']==154 and not result['unexpected'],result
        print('154 individual originals, no unexpected text and 3 bounded pen paths',flush=True)
    for mode,width,height in [('wide',1300,880),('side',820,390),('phone',390,830)]:
        page.set_viewport_size(dict(width=width,height=height))
        page.wait_for_selector(f'.tip-stage canvas[data-layout="{mode}"][data-tip]')
        data=json.loads((root/(mode+'.json')).read_text())
        assert sorted(ids)==sorted(map(int,data['routes']))
        sample=ids if '--all' in sys.argv else [6,59,123,191]
        expected={str(i):[data['steps'][j][0] for j in data['routes'][str(i)][1]] for i in sample}
        result=page.evaluate("""async routes=>{
          const origins={};let count=0;
          for(const [key,actions] of Object.entries(routes)){
            const id='TIP-'+key.padStart(3,'0');
            document.querySelector('#ihTips [data-tip="'+id+'"]').click();
            let canvas;
            for(let i=0;i<500;i++){
              canvas=document.querySelector('.tip-stage canvas[data-tip="'+id+'"]');
              if(canvas)break;
              if(document.querySelector('.tip-retry:not([hidden])'))throw Error('cannot load '+id);
              await new Promise(r=>setTimeout(r,20));
            }
            if(!canvas||canvas.parentNode.dataset.playing!=='false')throw Error('invalid state '+id);
            const seek=document.querySelector('.tip-controls input[type=range]');
            const check=(time,action)=>{
              seek.value=time;seek.dispatchEvent(new Event('input'));
              if(canvas.dataset.step!==action)throw Error(id+' at '+time+' expected '+action+' got '+canvas.dataset.step);
              origins[canvas.dataset.origin]=(origins[canvas.dataset.origin]||0)+1;
              count++;
            };
            actions.forEach((action,i)=>check(i*1.27+.76,action));
            check(+seek.max-1,'demo');check(actions.length*1.27+.5,'demo');check(.01,actions[0]);
          }
          return {count,origins};
        }""",expected)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth&&document.querySelector("#ihApp").scrollWidth<=innerWidth+1')
        print(mode,len(sample),result,flush=True)
    page.fill('#ihFindTip','存在しない項目XYZ')
    assert page.is_visible('#ihNoTip')
    page.fill('#ihFindTip','塗りつぶし')
    page.click('#ihTips [data-tip="TIP-006"]')
    page.wait_for_selector('.tip-stage canvas[data-tip="TIP-006"]')
    page.click('.tip-controls [aria-label="再生"]')
    page.wait_for_function('document.querySelector(".tip-controls input").valueAsNumber>.1')
    page.click('.tip-controls [aria-label="一時停止"]')
    page.set_viewport_size(dict(width=780,height=1100))
    page.wait_for_selector('.tip-stage[data-playing="false"] [data-layout=wide][data-tip="TIP-006"]')
    page.click('#ihGuideToggle')
    assert page.is_visible('#ihDetailSteps')
    page.click('#ihNavHome')
    page.wait_for_selector('#ihFeatureVisual canvas[data-tip]')
    page.click('#ihFeatureVisual')
    page.wait_for_selector('.ih-detail-copy canvas[data-tip]')
    page.goto(url+'#feature/taper')
    page.wait_for_selector('canvas[data-tip="TIP-018"]')
    page.click('#ihNavWorks')
    assert page.locator('.tip-stage').count()==0
    assert not errors,errors[:5]
    print('transport, search, resize, guidance, home, aliases and cleanup OK. Offline:',offline)
    browser.close()
