// Compare the renderer's premultiplied WebGL2 composite to the straight-alpha
// CPU export equations. This isolated test does not load any user documents.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const root=fileURLToPath(new URL('../../packages/brush-rt/dist/',import.meta.url));
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const pathname=new URL(route.request().url()).pathname;
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html>'});
    if(!/^\/(rt|legacy)\/[\w.-]+\.mjs$/.test(pathname))return route.abort();
    return route.fulfill({contentType:'text/javascript',body:await readFile(resolve(root,'.'+pathname))});
  });
  await page.goto('http://127.0.0.1/');
  const results=await page.evaluate(async()=>{
    const {GpuRenderer,blendArtworkPixel,TILE}=await import('/rt/index.mjs');
    const modes=['normal','darken','lighten','multiply','screen','color-burn','color-dodge','hard-light','overlay','soft-light',
      'difference','exclusion','linear-burn','linear-dodge','vivid-light','linear-light','pin-light','hard-mix','subtract','divide',
      'hue','saturation','color','luminosity','dissolve'];
    const r=await GpuRenderer.create(new OffscreenCanvas(TILE,TILE),TILE,TILE,'webgl2',{strokeHandoff:true,tiledPresentation:true});
    const b=r.backend,g=b.gl;
    r.requestWork=()=>{};
    r.setSurfaceStack(['back','front']);
    function upload(id,bytes){
      const tile=b.tile('0,0',id);
      g.bindTexture(g.TEXTURE_2D,tile.layer[tile.l].t);
      g.texSubImage2D(g.TEXTURE_2D,0,0,0,TILE,TILE,g.RGBA,g.UNSIGNED_BYTE,bytes);
      tile.committedId=-1;b.dirtyConfirmed.add('0,0');
    }
    // Repeat all nine pairings of transparency, partial alpha and opaque
    // color. Nonzero RGB under transparent pixels exposes color leakage.
    const input=(rgb,period)=>Uint8Array.from({length:TILE*TILE*4},(_,i)=>i%4===3?[0,128,255][Math.floor(i/period)%3]:rgb[i%4]);
    const src=input([191,33,84],12),back=input([44,181,227],4);
    upload('back',back);upload('front',src);
    const mask={shape:'pixels',x:0,y:0,scaleX:1,scaleY:1,enabled:true,density:1,inverted:false,tiles:{'0,0':'80','1,0':'ff','0,1':'00','1,1':'ff'}};
    const effect={enabled:true,mask,invert:true,saturation:1,brightness:0,contrast:1};
    const tone={source:'self',channel:'red',darkStart:0,darkEnd:.5,lightStart:.75,lightEnd:1};
    const samples=[];
    for(const option of ['plain','mask','clip','both','tone'])for(const space of ['encoded','linear'])for(const mode of modes){
      const useMask=['mask','both','tone'].includes(option),clip=['clip','both'].includes(option);
      const blend={space,mode,seed:1943711,...useMask?{effect}:{},...option==='tone'?{tone}:{}};
      r.setSurfaceStyles([
        {surfaceKey:'back',visible:true,opacity:1,...clip?{mask}:{}},
        {surfaceKey:'front',visible:true,opacity:1,blend,...useMask?{mask}:{},...clip?{clipKey:'back'}:{}}
      ]);
      await r.drain();
      const actual=await b.readViewport(),expected=new Uint8ClampedArray(back);
      if(g.getError()||r.errors.length)throw Error('render '+r.errors);
      let max=-1,example,count=0;
      for(let y=0;y<TILE;y+=31)for(let x=0;x<TILE;x++){
        const i=4*(y*TILE+x),coverage=x>=64?1:y>=64?0:128/255;
        const scale=useMask?coverage:1,clipAlpha=clip?coverage*back[i+3]/255:1;
        if(clip)expected[i+3]=Math.round(clipAlpha*255);
        blendArtworkPixel(expected,i,src,src[i+3]/255*scale*clipAlpha,blend,x,y,scale);
        for(let c=0;c<3;c++)expected[i+c]*=expected[i+3]/255;
        const error=Math.max(...expected.slice(i,i+4).map((v,j)=>Math.abs(v-actual[i+j])));
        if(error>max){max=error;example=[x,y,...expected.slice(i,i+4),...actual.slice(i,i+4)];}
        count++;
      }
      samples.push({option,space,mode,max,count,example});
    }
    r.destroy();return samples;
  });
  assert.deepEqual(errors,[]);
  assert.equal(results.length,250);
  // Allow a one-byte round at the base layer and one on the composite.
  assert.deepEqual(results.filter(result=>result.max>2),[]);
  console.log({frames:results.length,pixels:results.reduce((sum,r)=>sum+r.count,0),maxError:Math.max(...results.map(r=>r.max))});
}finally{await browser.close();}
