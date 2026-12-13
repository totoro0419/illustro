import base64, subprocess, json, pathlib
from playwright.sync_api import sync_playwright
old='b6170f6137749b57550c1ca0cf190a7bcefe57e3'
module='data:text/javascript;base64,'+base64.b64encode(subprocess.check_output(['git','show',old+':packages/brush-rt/src/layer-blending.mjs'])).decode()
with sync_playwright() as pw:
    b=pw.chromium.launch()
    p=b.new_page(viewport={'width':1440,'height':900})
    p.goto('http://127.0.0.1:8765/prototypes/action-workspace/index.html')
    p.click('#demo'); p.wait_for_selector('#art')
    result=p.evaluate("""async module=>{
      const {blendArtworkPixel}=await import(module);
      const colors=[[0,0,0,0],[20,100,180,255],[180,80,20,255],[220,140,80,128],[40,220,120,64],[255,255,255,255]];
      function canvas(rgba){let c=document.createElement('canvas');c.width=c.height=1;let x=c.getContext('2d');x.putImageData(new ImageData(new Uint8ClampedArray(rgba),1,1),0,0);return c}
      function read(c){return [...c.getContext('2d').getImageData(0,0,1,1).data]}
      let modes={};
      for(const [mode,op] of [['normal','source-over'],['multiply','multiply'],['screen','screen'],['overlay','overlay'],['linear-dodge','lighter']]){
        let cases=0,exact=0,max=0,opaqueMax=0,example=null;
        for(const a of colors)for(const z of colors)for(const opacity of [25,50,100]){
          const back=canvas(a),src=canvas(z),dest=canvas([0,0,0,0]),d=new Uint8ClampedArray(read(back)),s=read(src);
          blendArtworkPixel(d,0,s,s[3]/255*opacity/100,{mode,space:'srgb'},0,0);
          render(dest.getContext('2d'),[{id:1,canvas:back,show:true,mode:'source-over',opacity:100},{id:2,canvas:src,show:true,mode:op,opacity}]);
          const out=read(dest),delta=Math.max(...out.map((x,i)=>Math.abs(x-d[i])));cases++;if(!delta)exact++;if(a[3]===255&&z[3]===255)opaqueMax=Math.max(opaqueMax,delta);
          if(delta>max){max=delta;example={a,z,opacity,old:[...d],trial:out}}
        }
        modes[mode]={cases,exact,max,opaqueMax,example};
      }
      return modes
    }""",module)
    catalog=p.evaluate("""()=>{let out=[];for(const entry of index3){commands();const q=$('lookup');q.value=entry[0];q.oninput();const a=[...$('results').querySelectorAll('button')].filter(x=>x.querySelector('small')?.textContent.startsWith(entry[0]+' ·'));if(a.length===1)a[0].click();out.push({id:entry[0],found:a.length===1,jump:!!$('jump3'),route:!!entry[6]});if(dialog.open)dialog.close()}return out}""")
    p.evaluate("()=>choose('area')")
    p.click('#all')
    before=p.evaluate("()=>!!selection&&hasInk(selection)")
    p.click('#invert')
    after=p.evaluate("()=>!!selection&&hasInk(selection)")
    b.close()
out={'blend':result,'catalog':{'total':len(catalog),'found':sum(x['found'] for x in catalog),'jump':sum(x['jump'] for x in catalog),'mismatches':[x for x in catalog if x['route']!=x['jump'] or not x['found']]},'selection_all_invert':{'before_nonempty':before,'after_nonempty':after}}
pathlib.Path('audit-results').mkdir(exist_ok=True)
pathlib.Path('audit-results/closing.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
print(json.dumps(out,ensure_ascii=False))
