// Compare the editor's transformed 512px paper and 128px eraser mirror with an
// unsplit copy of the same source. Both samples use the same absolute screen coordinates.
// Run against a disposable build with RT_PLAYWRIGHT_PATH and HANDOFF_CHROMIUM.
const {chromium}=require(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
 try{
 const page=await browser.newPage({viewport:{width:1000,height:760},locale:'ja-JP',deviceScaleFactor:Number(process.env.DPR)||1});
 page.setDefaultTimeout(60000);
 const url=new URL(process.argv[2]);url.searchParams.set('perf','1');url.hash='home';
 await page.goto(url.href);
 await page.locator('#ihStart').click();
 await page.locator('#ihNewCreate').click();
 await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#app').dataset.preparing);
 await page.evaluate(async()=>{
   const r=window.__illustroPerformance.probe().renderer;
   const source=new OffscreenCanvas(1024,1024);
   const ctx=source.getContext('2d');
   ctx.fillStyle='#272a30';ctx.fillRect(0,0,1024,1024);
   ctx.fillStyle='#bbb';ctx.fillRect(512,0,512,1024);
   ctx.fillStyle='#ce3669';ctx.fillRect(0,509,1024,3);
   ctx.fillStyle='#12caff';ctx.fillRect(511,0,1,1024);
   for(let x=0;x<1024;x+=11){ctx.fillStyle='#999a99';ctx.fillRect(x,515,3,509);}
   const screens=Array.from({length:2},()=>{
     const stage=document.createElement('div');
     Object.assign(stage.style,{position:'fixed',left:'0',top:'0',width:'1000px',height:'380px',background:'#eee',zIndex:999999,overflow:'hidden'});
     document.body.append(stage);
     const c=document.createElement('canvas');stage.append(c);
     const scene=new r.viewportScene.constructor(c);
     return {scene,c,stage};
   });
   window.loadPaper=async mirror=>{
     for(const [i,s] of screens.entries()){
       s.paper?.destroy();
       const d=s.paper=new r.documentPresentation.constructor(s.c,1024,1024,{mirror});
       const tiles=[],step=i===1?1024:mirror?128:512;
       for(let y=0;y<1024;y+=step)for(let x=0;x<1024;x+=step)
         tiles.push({x,y,w:step,h:step,key:x+','+y,bitmap:await createImageBitmap(source,x,y,step,step)});
       if(mirror)d.apply(tiles,'#fff');else await d.applyCooperatively(tiles,()=>true,true);
     }
   };
   window.reference=v=>screens[1].stage.style.visibility=v?'visible':'hidden';
   window.place=([z,angle,gesture,pixel])=>{
     const v=[1000*devicePixelRatio,380*devicePixelRatio,1000,380,1024,1024,z,angle,.39,.12,1,1,0,pixel,0,0];
     for(const {paper,scene} of screens){
       scene.complete();
       if(gesture){
         const base=v.slice();base[6]=.65;base[7]=0;
         paper.update(base,true);scene.begin(base);scene.move(v);paper.moveView?.(v);
       }else paper.update(v);
     }
   };
 });
 let worst=0;
 for(const mirror of [false,true]){
   await page.evaluate(m=>window.loadPaper(m),mirror);
   for(const view of [[1.328,0,false,0],[5.12,.31,true,0],[3.333,-.49,false,0],[.721,.13,true,0],[5.77,.28,false,1]]){
     await page.evaluate(v=>window.place(v),view);
     const pair=[];
     for(const show of [false,true]){
       await page.evaluate(v=>window.reference(v),show);
       pair.push((await page.screenshot({clip:{x:365,y:90,width:270,height:200}})).toString('base64'));
     }
     const bad=await page.evaluate(async images=>{
       const [a,b]=await Promise.all(images.map(async src=>{
         const img=await createImageBitmap(await (await fetch('data:image/png;base64,'+src)).blob());
         const ctx=new OffscreenCanvas(img.width,img.height).getContext('2d');
         ctx.drawImage(img,0,0);
         return ctx.getImageData(0,0,img.width,img.height).data;
       }));
       let n=0,range=0;
       for(let i=0;i<a.length;i+=4){
         if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>2)n++;
         range=Math.max(range,Math.abs(a[i]-a[0]));
       }
       if(range<90)throw Error('Pattern not visible');
       return n;
     },pair);
     console.log(mirror?'mirror':'paper',view,bad);
     worst=Math.max(worst,bad);
   }
 }
 assert.equal(worst,0);
 }finally{await browser.close()}
})()
