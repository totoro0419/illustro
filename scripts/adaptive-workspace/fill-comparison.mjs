// Render the exact 144px synthetic inputs and masks produced by fill-contours.test.ts.
import {readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const [before,after]=process.argv.slice(2,4).map(path=>JSON.parse(readFileSync(path,'utf8')));
const cases=[
 ['offset_centres',1,0,'片側が短い角','中心線あり'],
 ['hair_pixels',1,15,'髪の毛先','画像のみ'],
 ['two_pixels',1,45,'対角の二つの隙間','画像のみ'],
 ['parallel_pixels',3,45,'開いた平行線','画像のみ'],
 ['offset_pixels',3,165,'残った塗り漏れ','画像のみ']
].map(([key,radius,angle,label,type])=>{
 const sample=a=>a.samples.find(s=>s.key===key&&s.radius===radius&&s.angle===angle);
 const old=sample(before),current=sample(after);
 assert(old&&current);assert.equal(old.ink,current.ink);
 const text=s=>s.actual===s.expected?'意図どおり':s.expected?'閉じすぎ':'外へ漏れた';
 return {label,sub:type+'  ·  '+(2*radius+1)+' px  ·  '+angle+'°',ink:old.ink,
  masks:[old.mask,current.mask],status:[text(old),text(current)]};
});
const score=a=>Object.values(a.stats).reduce((n,v)=>n+v.correct,0).toLocaleString('ja-JP');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM});
try{
 const page=await browser.newPage({viewport:{width:1700,height:1272}});
 const png=await page.evaluate(({cases,summary})=>{
  const c=document.createElement('canvas');c.width=1700;c.height=1272;
  const g=c.getContext('2d');g.imageSmoothingEnabled=false;
  const rect=(x,y,w,h,color)=>{g.fillStyle=color;g.fillRect(x,y,w,h);};
  const ink='#222933',sub='#5c6671',green='#10705e';
  const text=(label,x,y,size,weight=400,color=ink,align='left')=>{
   g.font=weight+' '+size+'px "Noto Sans CJK JP",sans-serif';
   g.fillStyle=color;g.textAlign=align;g.fillText(label,x,y);
  };
  rect(0,0,c.width,c.height,'#f2f3f4');
  text('ILLUSTRO     /     05     /     FILL',42,50,19,700,green);
  text('隙間の補完と塗り分け',42,111,42,700);
  text(summary,1656,108,29,700,ink,'right');
  text('中央をタップしたときの塗り範囲を緑で表示。右端は改修後も外へ漏れた例。',42,158,21,400,sub);
  rect(42,180,1614,2,'#cdd2d7');
  for(const [i,row] of ['元の線','改修前','改修後'].entries())text(row,42,385+i*324,28,700,i===2?green:ink);
  for(const [i,x] of cases.entries()){
   const left=153+i*305;
   text(x.label,left+144,220,24,700,ink,'center');
   text(x.sub,left+144,250,18,400,sub,'center');
   const board=document.createElement('canvas');board.width=board.height=144;
   const ctx=board.getContext('2d'),wall=atob(x.ink);
   for(let j=0;j<3;j++){
    const top=272+j*324,mask=j?atob(x.masks[j-1]):null;
    const img=ctx.createImageData(144,144);
    for(let p=0;p<wall.length;p++)img.data.set(wall.charCodeAt(p)?[32,40,48,255]:
     mask?.charCodeAt(p)?[70,183,154,255]:[255,255,255,255],p*4);
    ctx.putImageData(img,0,0);g.drawImage(board,left,top,288,288);
    if(j){
     const status=x.status[j-1];
     text(status,left+144,top+314,19,700,status==='意図どおり'?green:'#9d422d','center');
    }
   }
  }
  return c.toDataURL().split(',')[1];
 },{cases,summary:'判定一致    '+score(before)+'  →  '+score(after)+'  /  1,152 件'});
 writeFileSync(process.argv[4],Buffer.from(png,'base64'));
}finally{await browser.close();}
