// Run on an adaptive workspace build with Chromium. Sample the composited
// viewport: reading the document alone cannot detect duplicate or blank frames.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createCanvas,loadImage} from '@napi-rs/canvas';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({hasTouch:true,serviceWorkers:'block',viewport:{width:1280,height:820},locale:'ja-JP',reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const $=s=>page.locator(s),click=s=>$(s).click();
  // Move the red square while the green square on the same layer stays still.
  const input=createCanvas(1280,960),brush=input.getContext('2d');
  brush.fillStyle='#ff0040';brush.fillRect(580,420,120,120);
  brush.fillStyle='#00cc48';brush.fillRect(580,180,120,120);
  await page.goto(process.argv[2]+'?perf=1&backend=webgl2#home');
  await $('#ihStart').waitFor();
  await page.setInputFiles('#openFile',{name:'test.png',mimeType:'image/png',buffer:input.toBuffer('image/png')});
  await click('dialog[open] button:text-is("編集用に開く")');
  await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  const canvas=$('#canvas');
  assert.equal(await canvas.getAttribute('data-backend'),'WebGL2');
  const revision=()=>canvas.getAttribute('data-revision-id');
  const box=await canvas.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  const side=120*JSON.parse(await canvas.getAttribute('data-view')).zoom;
  const drag=async(a,b,c,d,steps=4)=>{
    await page.mouse.move(x+a,y+b);await page.mouse.down();
    await page.mouse.move(x+c,y+d,{steps});await page.mouse.up();
  };
  await click('#selection');
  await drag(-72,-72,72,72);
  await click('[data-command=transform]:visible');
  await $('[data-canvas-handles]').waitFor();

  const client=await page.context().newCDPSession(page),frames=[];
  const record=({sessionId,data})=>{
    void client.send('Page.screencastFrameAck',{sessionId});
    frames.push(Buffer.from(data,'base64'));
  };
  client.on('Page.screencastFrame',record);
  await client.send('Page.startScreencast',{format:'png',everyNthFrame:1});
  const touch=(type,dx)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:dx==null?[]:[{id:1,x:x+dx,y}]});
  const pause=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
  const settle=()=>page.evaluate(()=>window.__illustroPerformance.probe().renderer.drain());
  const initial=await revision();
  await pause();
  await touch('touchStart',0);
  await touch('touchMove',170);
  await $('[data-drag-preview]').waitFor();
  // Cancel after the renderer has shown the dragged pose, not during startup.
  await settle();await pause();
  await touch('touchCancel');
  await settle();await pause();
  assert.equal(await revision(),initial);
  for(const [from,to] of [[0,170],[170,0]]){
    const rev=await revision();
    await drag(from,0,to,0,5);
    await page.waitForFunction(id=>document.querySelector('#canvas').dataset.revisionId!==id&&!document.querySelector('[data-drag-preview]'),rev);
  }
  await pause();
  await client.send('Page.stopScreencast');
  client.off('Page.screencastFrame',record);

  const ctx=createCanvas(460,360).getContext('2d'),samples=[];
  for(const frame of frames){
    ctx.drawImage(await loadImage(frame),120-x,230-y);
    const rgba=ctx.getImageData(0,0,460,360).data;
    let red=0,green=0,min=Infinity,max=-Infinity;
    for(let i=0;i<rgba.length;i+=4){
      const r=rgba[i],g=rgba[i+1],b=rgba[i+2];
      if(r>190&&g<95&&b<150){
        red++;const u=(i/4)%460-120;min=Math.min(u,min);max=Math.max(u,max);
      }
      if(g>145&&r<90&&b<150)green++;
    }
    samples.push({red,green,width:max-min+1,center:(min+max)/2});
  }
  // Allow antialiasing and the small transform crosshair. A second image
  // increases either the footprint or area, even if both poses overlap.
  const area=side*side;
  const doubled=samples.filter(s=>s.red>area*1.1||s.width>side*1.1);
  const missing=samples.filter(s=>s.red<area*.9||s.green<area*.9);
  const counts=samples.map(s=>s.red);
  console.log({frames:frames.length,doubled:doubled.length,missing:missing.length,red:[Math.min(...counts),Math.max(...counts)]});
  assert.deepEqual(errors,[]);
  assert.deepEqual(doubled,[]);
  assert.deepEqual(missing,[]);
  assert(samples.some(s=>Math.abs(s.center-170)<3),'No translated frame');
  assert(samples.some(s=>s.center>20&&s.center<150),'No intermediate motion sampled');
  assert(Math.abs(samples.at(-1).center)<3,'Image did not return to the start');

  // Off-centre touch, cancellation and switching to ink must use the
  // displayed quadrilateral, with no other corner moving or new Apply bar.
  await click('[data-transform-mode=trapezoid]');
  const corners=()=>$('[data-canvas-handles] circle').evaluateAll(items=>items.map(el=>{
    const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
  }));
  const before=await corners(),rev=await revision();
  assert.equal(before.length,4);
  const first=before[0];
  const moveCorner=async end=>{
    const send=(type,dx,dy)=>client.send('Input.dispatchTouchEvent',{type,
      touchPoints:dx==null?[]:[{id:1,x:first.x+3+dx,y:first.y-2+dy}]});
    await send('touchStart',0,0);await send('touchMove',28,17);await pause();
    await send(end);await pause();
  };
  await moveCorner('touchCancel');
  assert.deepEqual(await corners(),before);
  await moveCorner('touchEnd');
  const after=await corners();
  assert.deepEqual(after.slice(1),before.slice(1));
  assert(Math.hypot(after[0].x-first.x-28,after[0].y-first.y-17)<1);
  assert.equal(await revision(),rev);
  assert(!await $('#draftChoice').isVisible());
  await click('#paint');
  await page.waitForFunction(id=>document.querySelector('#canvas').dataset.revisionId!==id&&
    document.querySelector('#app').dataset.activeTool==='paint'&&!document.querySelector('[data-transform-stage]'),rev);
  assert(!await $('#transformQuick').isVisible());
  assert.equal(await $('#studioSelection button:visible').count(),1);
  await click('#studioSelection [data-command=clear]');
  assert(!await $('#studioSelection').isVisible());
  assert.deepEqual(errors,[]);
  console.log('Independent corner, touch cancel, auto-commit and selection release OK');
}finally{await browser.close();}
