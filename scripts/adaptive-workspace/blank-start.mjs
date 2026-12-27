// Supply the preview URL served from the built adaptive workspace.
// The fresh browser context never touches an existing user's works.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);
url.hash='home';
url.search='?perf=1';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1200,height:816}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.Worker=class extends Worker{
      constructor(src,options){
        super(src,options);
        const post=this.postMessage.bind(this);
        if(String(src).includes('drawing.worker'))this.postMessage=(m,...args)=>{
          if(m.method==='init'&&!window.released){
            window.resumeDevice=()=>{window.released=true;post(m,...args);};
            return;
          }
          post(m,...args);
        };
        if(String(src).includes('persistence.worker'))this.postMessage=(m,...args)=>{
          if(m.type==='init'&&m.newBlank){
            if(!window.failBase){
              window.failBase=()=>this.onmessage({data:{id:m.id,ok:false,error:'test base error'}});
              return;
            }
            window.retried=true;
          }
          if(m.type==='protect'&&!window.retried)window.outOfOrder=true;
          post(m,...args);
        };
      }
    };
  });
  await page.goto(url.href);
  const click=id=>page.locator('#'+id).evaluate(el=>el.click());
  await click('ihStart');
  await click('ihTransparent');
  await click('ihNewCreate');
  await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert);
  const canvas=page.locator('#canvas'),box=await canvas.boundingBox();
  assert.equal(await canvas.getAttribute('data-backend'),'canvas2d');
  await page.mouse.move(box.x+box.width/2-30,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+30,box.y+box.height/2+6,{steps:5});
  await page.mouse.up();
  assert.equal(await canvas.getAttribute('data-committed-strokes'),'0');
  await page.evaluate(()=>window.resumeDevice());
  await page.waitForFunction(()=>!document.querySelector('.surface').inert&&['WebGL2','WebGPU'].includes(document.querySelector('#canvas').dataset.backend));
  await page.mouse.move(box.x+box.width/2-30,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+30,box.y+box.height/2+6,{steps:5});
  await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('#canvas').dataset.committedStrokes==='1');
  const revision=await canvas.getAttribute('data-revision-id');
  assert.equal(await page.locator('#saveState').getAttribute('data-autosave-pending'),'true');
  await page.evaluate(()=>window.failBase());
  await page.waitForFunction(()=>window.retried&&document.querySelector('#saveState').dataset.protectedThrough==='1');
  assert.equal(await page.evaluate(()=>!!window.outOfOrder),false);
  assert.equal(await canvas.getAttribute('data-revision-id'),revision);
  assert.equal(await canvas.getAttribute('data-committed-strokes'),'1');
  assert.deepEqual(errors,[]);
  console.log('Initial ink protected and transferred once');
}finally{await browser.close();}
