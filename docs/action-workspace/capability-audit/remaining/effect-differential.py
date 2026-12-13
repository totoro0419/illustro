"""Independent old filter execution vs shipped trial worker; no app mutation."""
import json,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path.cwd()
with sync_playwright() as pw:
 b=pw.chromium.launch(args=['--disable-dev-shm-usage'])
 p=b.new_page(viewport={'width':1440,'height':900})
 p.goto(sys.argv[1]); p.add_script_tag(path=str(root/'audit-results/old-reference.js'))
 results=p.evaluate(r"""async()=>{
 const w=13,h=11, source=Uint8ClampedArray.from({length:w*h*4},(_,i)=>i%4===3?[0,55,128,255][Math.floor(i/4)%4]:(i*43+Math.floor(i/4)*11)%256);
 // Canonicalize fully transparent pixels, as real canvas input does.
 for(let i=0;i<source.length;i+=4)if(!source[i+3])source.fill(0,i,i+3);
 const mask=Uint8Array.from({length:w*h},(_,i)=>[0,64,128,255][i%4]);
 const resource={kind:'displacement',name:'audit',width:2,height:2,bytes:btoa(String.fromCharCode(0,255,128,128,255,0,64,192))};
 const lut=oldFX.parseCube('LUT_1D_SIZE 2\n0.2 0.1 0.4\n0.9 0.8 0.7','audit');
 const rows=[];
 for(const [kind,def] of Object.entries(oldFX.rasterEffects)){
   const base={...oldFX.newEffect(kind)};
   if(kind==='lut')base.resource=lut;
   if(kind==='displace')base.resource=resource;
   const cases=[['default',base,null],['mask',base,mask],['strength', {...base,strength:47},mask],['multiply',{...base,blend:'multiply',strength:71},mask],['screen',{...base,blend:'screen'},mask],['difference',{...base,blend:'difference'},mask]];
   if(kind==='lens')cases.push(['depth-map',{...base,resource},mask]);
   for(let i=0;i<def.parameters.length;i++)for(const end of ['min','max']){
     const v=base.values.slice();v[i]=def.parameters[i][end];
     cases.push(['parameter-'+i+'-'+end,{...base,values:v},mask])
   }
   let pass=0,rejected=0,diff=0,errors=[];
   for(const [name,step,m] of cases){
     let old,trial,oe,te;
     try{old=oldFX.applyRasterEffects(source.slice(),w,h,[step],m?.slice()||null)}catch(e){oe=e.message}
     try{trial=await runFX({},source.slice(),m?.slice()||null,w,h,step)}catch(e){te=e.message}
     if(oe||te){if(oe&&te&&oe===te){rejected++;continue}errors.push({name,oe,te});diff++;continue}
     if(old.length!==trial.length||old.some((v,i)=>v!==trial[i])){diff++;errors.push({name,first:old.findIndex((v,i)=>v!==trial[i])})}else pass++;
   }
   const before=source.slice();
   // Separate condition: the old worker accepts alphaLocked; the trial worker does not.
   const lockStep={...base,strength:80};
   let lockedDiff=null;
   try{const locked=oldFX.applyRasterEffects(before,w,h,[lockStep],mask,true);
   const out=await runFX({},before.slice(),mask.slice(),w,h,lockStep);
   lockedDiff=locked.some((v,i)=>v!==out[i]);}catch{}
   rows.push({id:def.id,kind,cases:cases.length,pass,rejected,diff,errors,alphaLockDifferent:lockedDiff});
 }
 return rows;
 }""")
 (root/'audit-results/effect-differential.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
 for x in results: print(json.dumps(x,ensure_ascii=False),flush=True)
 print('EFFECT_SUMMARY '+json.dumps({k:sum(x[k] for x in results) for k in ['cases','pass','rejected','diff']}|{'effects':len(results),'alpha_lock_differences':sum(x['alphaLockDifferent'] is True for x in results)}),flush=True)
 b.close()
 assert len(results)==36
