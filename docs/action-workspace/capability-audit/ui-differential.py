import json,re,pathlib
from playwright.sync_api import sync_playwright
result={}
with sync_playwright() as pw:
    b=pw.chromium.launch(args=['--no-sandbox','--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    old=b.new_page(viewport={'width':1440,'height':900})
    new=b.new_page(viewport={'width':1440,'height':900})
    old.set_default_timeout(30000)
    new.set_default_timeout(30000)
    def select_options(p,id):
        return p.locator('#'+id+' option').evaluate_all('(xs)=>xs.map(x=>({value:x.value,label:x.textContent.trim()}))')
    def attrs(p,id):
        return p.locator('#'+id).evaluate('(x)=>({min:x.min,max:x.max,step:x.step,value:x.value})')
    old.goto('http://127.0.0.1:4173/?backend=webgl2')
    old.locator('#ihStart').click()
    if not old.locator('#ihCanvasSetup').evaluate('e=>e.open'):
        old.locator('#ihCanvasSetup > summary').click()
    # Compare validators without attempting a high-memory canvas allocation.
    old.locator('#ihNewWidth').fill('4000');old.locator('#ihNewHeight').fill('4000')
    result['old_dimension_form_4000']={'native_valid':old.locator('#ihBlankForm').evaluate('e=>e.checkValidity()'),'button_enabled':old.locator('#ihNewCreate').is_enabled(),'width':attrs(old,'ihNewWidth')}
    old.locator('#ihNewWidth').fill('512');old.locator('#ihNewHeight').fill('384')
    old.locator('#ihNewBackground').select_option('transparent',force=True)
    old.locator('#ihNewCreate').click()
    old.wait_for_function("!document.querySelector('#brush')?.disabled && document.querySelector('#canvas')?.dataset.documentWidth==='512'",timeout=90000)
    new.goto('http://127.0.0.1:8765/prototypes/action-workspace/index.html')
    new.locator('#demo').click();new.wait_for_selector('#art')
    result['brushes']={'old':select_options(old,'brush'),'trial':new.evaluate("()=>{brushBox();return [...document.querySelectorAll('[id^=pen]')].filter(x=>/^pen[0-9]+$/.test(x.id)).map(x=>x.textContent.trim())}")}
    result['brush_size']={'old':attrs(old,'sizeNumber'),'trial':attrs(new,'trialSize')}
    result['blend_modes']={'old':select_options(old,'layerBlendChoice'),'trial':select_options(new,'blend')}
    result['old_controls']={}
    for id in ['brushFlow','brushPressure','brushStabilization','brushTipShape','brushTextureKind','brushCurveX','brushCurveY','brushSearch','brushFavorite','brushRecoverLast','guideStrength','seamlessCount','pixelGridThreshold','pixelGridColor','layerClipping','layerAlphaLock','layerContentLock','layerPositionLock','colorModelRGB','colorModelHSL','colorPickerMode']:
        loc=old.locator('#'+id)
        if loc.count():
            result['old_controls'][id]=loc.first.evaluate('(e)=>({tag:e.tagName,type:e.type,min:e.min,max:e.max,step:e.step,value:e.value,options:e.options?[...e.options].map(x=>x.textContent):null})')
    new.evaluate('()=>dialog.close()')
    new.locator('#export').click()
    result['export']={'old_formats':select_options(old,'exportFormat'),'old_scale':attrs(old,'exportPixelScale'),'old_quality':attrs(old,'exportQuality'),'old_scope':select_options(old,'exportLayerScope'),'trial_formats':select_options(new,'format'),'trial_ratios':select_options(new,'ratio'),'trial_quality':attrs(new,'quality')}
    new.evaluate('()=>{dialog.close();createForm()}')
    new.locator('#pw').fill('4000');new.locator('#ph').fill('4000')
    result['trial_dimension_form_4000']={'button_enabled':new.locator('#goDraw').is_enabled(),'message':new.locator('#invalidSize').inner_text()}
    new.locator('#pw').fill('512.4');new.locator('#ph').fill('384')
    result['trial_fractional_px']={'button_enabled':new.locator('#goDraw').is_enabled(),'preview':new.locator('#resolution').inner_text()}
    new.evaluate('()=>dialog.close()')
    result['prototype_history_limit']=new.evaluate("()=>({limit:Math.min(20,Math.max(2,Math.floor(30000000/(W*H)))),size:[W,H]})")
    # Old R2 add-layer command and trial cap, in isolated blank/test workspaces.
    old_count=old.locator('#layerList [data-layer-id]').count()
    for i in range(max(0,13-old_count)):
        previous=old.locator('#layerList [data-layer-id]').count()
        old.locator('#addLayer').evaluate('e=>e.click()')
        old.wait_for_function('(n)=>document.querySelectorAll("#layerList [data-layer-id]").length>n',arg=previous,timeout=15000)
    old_count=old.locator('#layerList [data-layer-id]').count()
    trial_count=new.evaluate("""()=>{while(layers.length<12&&!atLimit())addLayer('audit');const before=layers.length;addLayer('13th');return {before,after:layers.length,limit:atLimit()}}""")
    result['layer_cap']={'old_count':old_count,'trial':trial_count}
    assert old_count>=13 and trial_count['before']==12 and trial_count['after']==12
    # Import the byte-identical pinned old R2 module, not a reconstructed equation.
    result['blend_pixels']=new.evaluate("""async()=>{
        const {blendArtworkPixel}=await import('/packages/brush-rt/src/layer-blending.mjs');
        const modes={normal:'source-over',multiply:'multiply',screen:'screen',overlay:'overlay','linear-dodge':'lighter'};
        const pairs=[[[27,127,231],[233,90,55]],[[255,0,128],[4,255,190]],[[128,128,128],[128,128,128]],[[0,0,0],[255,255,255]]];
        const values=[0,64,128,192,255],ops=[.25,.5,1],out={};
        for(const [mode,canvasMode] of Object.entries(modes)){
            let n=0,exact=0,alphaDiff=0,maxRGB=0,maxAlpha=0;const examples=[];
            for(const [bg,fg] of pairs)for(const da of values)for(const sa of values)for(const op of ops){
                const a=document.createElement('canvas'),s=document.createElement('canvas');
                a.width=a.height=s.width=s.height=1;
                const c=a.getContext('2d'),sc=s.getContext('2d');
                c.putImageData(new ImageData(Uint8ClampedArray.from([...bg,da]),1,1),0,0);
                sc.putImageData(new ImageData(Uint8ClampedArray.from([...fg,sa]),1,1),0,0);
                const dest=c.getImageData(0,0,1,1).data,src=sc.getImageData(0,0,1,1).data,expected=dest.slice();
                blendArtworkPixel(expected,0,src,src[3]/255*op,{mode,space:'encoded',seed:0},0,0);
                c.globalAlpha=op;c.globalCompositeOperation=canvasMode;c.drawImage(s,0,0);
                const actual=c.getImageData(0,0,1,1).data,diff=Array.from(expected,(v,i)=>Math.abs(v-actual[i]));
                n++;if(diff.every(x=>x===0))exact++;if(diff[3])alphaDiff++;
                if(expected[3]&&actual[3])maxRGB=Math.max(maxRGB,...diff.slice(0,3));
                maxAlpha=Math.max(maxAlpha,diff[3]);
                if((diff[3]>2||diff.slice(0,3).some(v=>v>5))&&examples.length<3)
                    examples.push({dest:[...dest],src:[...src],op,expected:[...expected],actual:[...actual]});
            }out[mode]={n,exact,alphaDiff,maxRGB,maxAlpha,examples};
        }return out;
    }""")
    assert result['blend_pixels']['linear-dodge']['maxAlpha']>2
    b.close()
pathlib.Path('audit-results').mkdir(exist_ok=True)
pathlib.Path('audit-results/ui-differential.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
print(json.dumps(result,ensure_ascii=False))
assert len(result['brushes']['trial'])==4
assert len(result['blend_modes']['old'])==25 and len(result['blend_modes']['trial'])==5
assert result['brush_size']['old']['max']=='4096' and result['brush_size']['trial']['max']=='160'
assert not result['trial_dimension_form_4000']['button_enabled']
