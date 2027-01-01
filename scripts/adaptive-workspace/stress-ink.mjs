// Optional high-load smoke test. All input goes through a fresh editor.
// Log DOM/queue times separately. None of these measure hardware latency.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);
url.search='?perf=1&diagnostics=1';url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'}),errors=[];
  page.setDefaultTimeout(90000);
  page.on('pageerror',e=>errors.push(e.message));
  const trace=process.env.INK_TRACE==='1';
  if(trace)await page.addInitScript(()=>{
    const mark=method=>{
      const m=window.inkTiming;
      if(!m)return;
      const timing=m.messages??={};
      timing[method]??=performance.now();
    };
    window.Worker=class extends Worker{
      constructor(...args){
        super(...args);
        const post=this.postMessage.bind(this);
        this.postMessage=(m,...rest)=>{
          const method=m?.method??m?.type;
          if(['begin','commit','protect','paintTiles','readTiles','restore'].includes(method))mark(method);
          return post(m,...rest);
        };
        this.addEventListener('message',({data:m})=>{
          if(['ink','painted','picture','commitReplies'].includes(m?.type))mark(m.type);
        });
      }
    };
  });
  await page.goto(url.href);
  const click=id=>page.locator('#'+id).evaluate(el=>el.click());
  const attr=key=>page.locator('#canvas').getAttribute('data-'+key);
  const revision=()=>attr('revision-id');
  const diagnostics=()=>page.evaluate(()=>JSON.parse(window.__illustroDiagnostics.report()));
  const edit=async action=>{
    const old=await revision();
    await action();
    await page.waitForFunction(id=>{
      const c=document.querySelector('#canvas').dataset;
      return c.revisionId!==id&&c.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy();
    },old,{timeout:25000}).catch(async error=>{
      console.error(await diagnostics(),await page.locator('#status').textContent());
      throw error;
    });
  };
  await click('ihStart');
  for(const k of ['Width','Height'])await page.locator('#ihNew'+k).evaluate(e=>{
    e.value='4000';e.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await click('ihTransparent');await click('ihNewCreate');
  await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&
    document.querySelector('#canvas').dataset.backend==='WebGL2');
  assert.equal(await attr('document-width'),'4000');assert.equal(await attr('document-height'),'4000');
  await page.evaluate(()=>{
    // Measure only the main-thread pixel installation for transient
    // composites. Worker composition and actual presentation are separate.
    window.mirrorBlits=[];
    for(const [prototype,method] of [[CanvasRenderingContext2D.prototype,'drawImage'],
      [ImageBitmapRenderingContext.prototype,'transferFromImageBitmap']]){
      const original=prototype[method];
      prototype[method]=function(...args){
        if(!this.canvas.closest?.('.illustro-live-composite'))return original.apply(this,args);
        const start=performance.now();
        const result=original.apply(this,args);
        window.mirrorBlits.push(performance.now()-start);
        return result;
      };
    }
    for(const kind of ['pointerdown','pointerup'])document.addEventListener(kind,e=>{
      const m=window.inkTiming;
      if(!m)return;
      if(e.type==='pointerdown'){m.down??=performance.now();m.count++;}
      else m.up=performance.now();
    },true);
  });
  async function draw(length,y,n=1,steps=6){
    const box=await page.locator('#canvas').boundingBox();
    const cx=Math.round(box.x+box.width/2),cy=Math.round(box.y+box.height/2);
    const revs=(await diagnostics()).history.revisions;
    await page.evaluate(()=>{
      const m=window.inkTiming={count:0,maxFrameGap:0};
      const frame=t=>{
        if(window.inkTiming!==m)return;
        if(m.down&&m.frame)m.maxFrameGap=Math.max(m.maxFrameGap,t-m.frame);
        m.frame=t;requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    await edit(async()=>{
      for(let i=0;i<n;i++){
        await page.mouse.move(cx-length/2,cy+y+i*10);await page.mouse.down();
        await page.mouse.move(cx+length/2,cy+y+10+i*10,{steps});await page.mouse.up();
      }
    });
    const timing=await page.evaluate(trace=>{
      const m=window.inkTiming;
      delete window.inkTiming;
      const now=performance.now(),p=window.__illustroPerformance.read();
      const values={count:m.count,dragMs:Math.round(m.up-m.down),afterUpMs:Math.round(now-m.up),
        maxFrameGapMs:Math.round(m.maxFrameGap),rejected:p.handoff.rejected};
      if(trace&&m.count===1){
        // Convert page marks to the absolute timestamps used in Worker
        // submissions. Each row includes time relative to pen-up, CPU ms,
        // jobs, commands, composited tiles and the inline completion flag.
        const offset=performance.timeOrigin+m.up;
        values.fromUp=Object.fromEntries(Object.entries(m.messages??{}).map(([k,t])=>[k,Math.round(t-m.up)]));
        values.batches=p.publication.formal.filter(f=>f.at>=performance.timeOrigin+m.down)
          .map(f=>[Math.round(f.at-offset),Math.round(f.cpuMs),f.jobs,f.commands,f.compositedTiles,f.composeFinal]);
      }
      return values;
    },trace);
    console.log(await page.locator('#brush').inputValue(),timing);
    assert.equal(timing.count,n);assert.equal(timing.rejected,0);
    assert.equal((await diagnostics()).history.revisions-revs,n);
  }
  await draw(80,-145);
  for(let i=1;i<13;i++){
    await click('studioLayerTarget');await edit(()=>click('addLayerPage'));await click('paint');
    if(i===5)await draw(80,-127);
  }
  assert.equal(await page.evaluate(()=>window.__illustroPerformance.probe().controller.layers.length),13);
  await draw(80,-99,8,3);
  await draw(400,-30,1,38);
  for(const [id,y] of [['wet-13',0],['wet-01',35],['wet-14',70]]){
    await page.evaluate(id=>{
      for(const [key,value] of [['brushGroup','all'],['brush',id],['sizeNumber','120']]){
        const el=document.getElementById(key);el.value=value;
        el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
      }
    },id);
    assert.equal(await page.locator('#brush').inputValue(),id);
    await draw(115,y,1,10);
  }
  const final=await revision();
  for(const id of ['undo','redo']){
    await page.waitForFunction(key=>!document.getElementById(key).disabled,id,{timeout:10000});
    await edit(()=>click(id));
    console.log(id,'applied');
  }
  assert.equal(await revision(),final);
  await page.waitForFunction(()=>{
    const {saving}=JSON.parse(window.__illustroDiagnostics.report());
    return !saving.waiting&&!saving.protecting&&!saving.saving;
  });
  const {drawing,history,saving,incidents}=await diagnostics();
  const mirror=await page.evaluate(()=>{
    const times=window.mirrorBlits.sort((a,b)=>a-b);
    return {tiles:times.length,medianMs:times[Math.floor(times.length/2)]??null,
      maxMs:times.at(-1)??null,totalMs:times.reduce((a,b)=>a+b,0)};
  });
  console.log({drawing,history,saving,incidents,mirror});
  assert.equal(saving.failed,false);assert.equal(history.failures,0);
  assert.equal(drawing.logical+drawing.gpu+drawing.presentation+drawing.cancelled,0);
  assert.deepEqual(errors,[]);assert.deepEqual(incidents,[]);
}finally{await browser.close();}
