// Compare the retained dcdcc96 input profile with new freehand strokes.
// Run after building @illustro/brush-rt. No live document or user input.
import {createCanvas,ImageData} from '@napi-rs/canvas';
import {createServer} from 'vite';
import {writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {referenceBrushes,CanonicalBuilder,cpuReference,createPreset} from '@illustro/brush-rt';
const dir=resolve(process.argv[2]??'test-results/stroke-quality');
await mkdir(dir,{recursive:true});
const server=await createServer({configFile:false,appType:'custom',server:{middlewareMode:true,watch:null,hmr:false},optimizeDeps:{noDiscovery:true}});
const {standardBrushes}=await server.ssrLoadModule('/apps/editor/src/brushStarterPresets.ts').finally(()=>server.close());
const pens=standardBrushes(referenceBrushes);
const dotBrush=pens.find(p=>p.id==='foundation-g-pen'),loopBrush=pens.find(p=>p.name==='アニメ線画');
const plain=createPreset('probe','Probe',{size:1.6});
const context={forceFadeGeometry:'adaptive-v1',studioInput:true,freehandStabilizationScale:1,strongFreehand:true,distanceCorrection:true};
function draw(samples,strength,refined,preset=plain,release){
  const brush=structuredClone(preset);
  Object.assign(brush.stabilization,{constant:strength,fast:0});
  const b=new CanonicalBuilder(brush,[371,552],0,refined?{...context,stabilizationGeometry:'freehand-v2'}:context);
  for(const point of samples)b.accept(point);
  if(release)b.release(release);
  b.finish();
  return b.record();
}
// Weight by drawn distance. Extra curve samples must not dilute an error.
function rms(record,error){
  let distance=0,square=0;
  for(const c of record.commands){
    const dx=c[0]-c[16],dy=c[1]-c[17],len=Math.hypot(dx,dy);
    for(let i=0;i<8;i++){
      const f=(i+.5)/8;
      square+=error(c[16]+dx*f,c[17]+dy*f)**2*len/8;
    }
    distance+=len;
  }
  return +Math.sqrt(square/distance).toFixed(4);
}
const pen=(x,y,t,pressure=1)=>({x,y,t,pressure,pointerType:'pen'});
const arc=x=>20*Math.sin(x/40);
const series=(rate,y)=>Array.from({length:rate+1},(_,i)=>pen(160*i/rate,y(i/rate,i),1000*i/rate));
const zig=(_,i)=>i%2?-1.8:1.8;
const shake=t=>1.3*Math.sin(22*Math.PI*t)+.95*Math.sin(47*Math.PI*t);
const cases=[
  ['alternating',zig,(_,y)=>y],
  ['tremor',shake,(_,y)=>y],
  ['wave',t=>arc(t*160), (x,y)=>y-arc(x)],
  ['tremorWave',t=>arc(t*160)+shake(t),(x,y)=>y-arc(x)],
];
const results=[];
for(const rate of [60,120,240])for(const [name,fn,error] of cases)for(const strength of [0,.25,.5,.75,1]){
  const samples=series(rate,fn);
  const [before,after]=[false,true].map(next=>rms(draw(samples,strength,next),error));
  results.push({name,rate,strength,before,after});
}
await writeFile(resolve(dir,'stroke-quality.json'),JSON.stringify(results,null,2));
console.table(results.filter(r=>r.strength===1));
const sheet=createCanvas(1472,770),g=sheet.getContext('2d');
const text=(s,x,y,size=21,color='#3b424b',weight=400)=>{
  g.fillStyle=color;g.font=weight+' '+size+'px "Noto Sans CJK JP",sans-serif';g.fillText(s,x,y);
};
g.fillStyle='#f4f5f6';g.fillRect(0,0,sheet.width,sheet.height);
text('Illustro    /    線と筆圧の比較',34,49,28,'#242d36',700);
text('同一の入力から描画した画素を 3 倍に拡大',1000,49,19);
for(const [i,next] of [false,true].entries()){
  const left=32+i*720,scale=3,width=228,height=44;
  text(next?'第5次':'改修前',left,97,24,next?'#007968':'#485159',700);
  const plot=(y,strokes)=>{
    const pixels=strokes.reduce((base,record)=>cpuReference(record,width,height,base),new Uint8ClampedArray(width*height*4));
    const tile=createCanvas(width,height);tile.getContext('2d').putImageData(new ImageData(pixels,width,height),0,0);
    g.fillStyle='white';g.fillRect(left,y,width*scale,height*scale);
    g.imageSmoothingEnabled=false;g.drawImage(tile,left,y,width*scale,height*scale);
  };
  text('交互に振れる線   /   手ぶれ補正 100',left,134);
  plot(148,[draw(series(120,zig).map(s=>({...s,x:s.x+34,y:s.y+22})),1,next)]);
  text('短い線   /   移動通知がないまま離した場合',left,319);
  plot(333,[4,8,12,14].map((length,i)=>draw([pen(30+i*50,27,0)],1,next,plain,pen(30+length+i*50,20,10,0))));
  text('Gペンの点   /   筆圧 20・50・80・100 %',left,504);
  plot(518,[.2,.5,.8,1].map((pressure,i)=>draw([pen(36+52*i,22,0,pressure)],.25,next,dotBrush,pen(36+52*i,22,10,0))));
  const loop=draw(Array.from({length:49},(_,j)=>pen(40+22*Math.cos(j*Math.PI/24),40+22*Math.sin(j*Math.PI/24),j*9)),.54,next,loopBrush);
  const q=loop.geometry.at(-1);
  text('円の終点のずれ   '+Math.hypot(q.x-62,q.y-40).toFixed(2)+' px',left,694,20);
}
text('線は幅 1.6 px、点は Gペン 10 px。下段の円は半径 22 px、アニメ線画、9 ms 間隔で 49 点の試験値。',32,743,19);
await writeFile(resolve(dir,'Illustro-Stroke-5.png'),sheet.toBuffer('image/png'));
