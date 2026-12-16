"""Run from built checkout, CHROMIUM=/path/to/chromium python scripts/unified-engine/stack.py."""
import json,os,threading
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
http=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory='packages/brush-rt/dist'))
threading.Thread(target=http.serve_forever,daemon=True).start()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
 page=browser.new_page()
 page.goto('http://127.0.0.1:%d/'%http.server_port)
 result=page.evaluate("""async()=>{
 const {GpuRenderer}=await import('/rt/renderer.mjs')
 const r=await GpuRenderer.create(new OffscreenCanvas(512,512),4000,4000,'webgl2',{strokeHandoff:true,tiledPresentation:true,tileHistory:false});
 const b=r.backend,g=b.gl,ids=Array.from({length:13},(_,i)=>'layer'+i)
 r.requestWork=()=>{}
 b.setSurfaceStack(ids)
 const styles=ids.map((surfaceKey,i)=>({surfaceKey,visible:true,opacity:(i+7)/20}))
 r.setSurfaceStyles(styles)
 const update=(key,i,n)=>{
  const t=b.tile(key,ids[i])
  const rgba=new Uint8Array(128*128*4)
  for(let j=0;j<rgba.length;j+=4){rgba[j]=(i*13+n*31)&255;rgba[j+1]=j>>7;rgba[j+2]=i*11;rgba[j+3]=(i*39+j/4)&255}
  g.bindTexture(g.TEXTURE_2D,t.layer[t.l].t)
  g.texSubImage2D(g.TEXTURE_2D,0,0,0,128,128,g.RGBA,g.UNSIGNED_BYTE,rgba)
  t.contentVersion={};t.committedId=-1
 }
 const keys=[]
 for(let i=0;i<48;i++){const key=i===47?'31,31':(i%8)+','+Math.floor(i/8);keys.push(key);for(let l=0;l<13;l++)update(key,l,0)}
 const render=async enabled=>{
  b.unified=enabled
  for(const k of keys)b.dirtyConfirmed.add(k)
  const start=performance.now(),done=b.render(null,[],[])
  while(b.fence){b.poll();if(b.fence)await new Promise(r=>setTimeout(r,1))}
  await done
  const elapsed=performance.now()-start
  const pixels=b.readViewport(),hash=await crypto.subtle.digest('SHA-256',pixels)
  if(!pixels.some(x=>x))throw Error('blank')
  return {elapsed,hits:b.lastSubmission.lowerHits??0,passes:b.lastSubmission.compositedLayerPasses,hash:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')}
 }
 const rows=[]
 await render(true)
 for(const op of ['top','top','top','lower','opacity','hide','restore','reorder','clip']){
  if(op==='top')for(const k of keys)update(k,12,rows.length+1)
  if(op==='lower')update(keys[0],2,18)
  if(op==='opacity')styles[4].opacity=.81
  if(op==='hide')styles[5].visible=false
  if(op==='restore')styles[5].visible=true
  if(op==='reorder')b.setSurfaceStack([ids[1],ids[0],...ids.slice(2)])
  if(op==='clip')styles[4].clipKey=ids[3]
  r.setSurfaceStyles(styles)
  const on=await render(true),off=await render(false)
  if(on.hash!==off.hash)throw Error('mismatch '+op)
  rows.push({op,on,off})
 }
 r.destroy()
 return rows
}""")
 assert all(r['on']['hits']==48 for r in result[:3])
 assert result[4]['on']['passes']==48*9
 print(json.dumps(result))
 browser.close()
http.shutdown()
