(()=>{
let c,g;const init=(w=600,h=600)=>{c=document.createElement('canvas');c.width=w;c.height=h;g=c.getContext('2d',{willReadFrequently:true});g.lineJoin=g.lineCap='round';return c}, ink='#252248',cream='#fff4ce',red='#fc6955',gold='#ffbe4d',pi=Math.PI;
function path(d,f,s,w=4){let p=new Path2D(d);if(f){g.fillStyle=f;g.fill(p)}if(s){g.lineWidth=w;g.strokeStyle=s;g.stroke(p)}}
function dot(x,y,r,f,h=r){g.fillStyle=f;g.beginPath();g.ellipse(x,y,r,h,0,0,2*pi);g.fill()}
function grad(a,b,y=0,z=600){let l=g.createLinearGradient(0,y,0,z);l.addColorStop(0,a);l.addColorStop(1,b);return l}
function star(x,y,r,f,n=4){g.save();g.translate(x,y);let d='';for(let i=0;i<n*2;i++){let a=pi*i/n,r1=i%2?r*.36:r;d+=(i?'L':'M')+r1*Math.sin(a)+' '+(-r1*Math.cos(a))}path(d+'Z',f);g.restore()}
// All coordinates are in the 600 x 600 document. Keep the leaf, face and
// scarf isolated so the long-press and brush examples use actual layers.
const cocoa='#4a302a',fur='#c48249',shade='#a55b35',belly='#fff3d0',
  mask='#693e2c',scarfInk='#096968',scarfTeal='#14968d';
function oval(x,y,w,h,a,color){
  g.save();g.translate(x,y);g.rotate(a);dot(0,0,w,color,h);g.restore();
}
function band(d,f,width){path(d,null,f,width)}
const bg=init();
g.fillStyle='#fff6e6';g.fillRect(0,0,600,600);
dot(300,299,248,'#ffe2ac');
dot(309,531,214,'#f3d7b3',22);
for(const [x,y,r] of [[85,140,12],[80,371,20],[423,61,11],[532,234,21],[500,105,8],[150,95,6]]){
  star(x,y,r,r>15?'#fffaf2':'#f5aa45');
}
const body=init();
// Curved tail with three flat bands, tucked behind the body.
g.save();g.translate(445,436);g.rotate(.82);
dot(0,0,64,mask,126);g.clip();
for(const y of [-70,14,98])band('M-70 '+y+' Q-3 '+(y+33)+' 70 '+y,fur,49);
g.restore();
oval(279,427,136,112,0,shade);
oval(279,421,135,108,0,fur);
dot(279,462,86,belly,67);
for(const side of [-1,1]){
  oval(279+side*78,511,51,31,-side*.20,cocoa);
  oval(279+side*97,431,26,40,side*.47,mask);
}
const face=init();
for(const side of [-1,1]){
  dot(279+side*124,159,57,cocoa);
  dot(279+side*124,159,35,'#e39a6b');
}
dot(279,250,180,fur,147);
dot(279,277,186,fur,121);
dot(279,310,181,belly,85);
for(const side of [-1,1]){
  const x=279+side*77;
  oval(x,249,78,57,side*.44,mask);
  dot(279+side*65,242,15,'#271f20',21);
  dot(275+side*65,235,5,'#fffcef');
  oval(279+side*69,176,19,7,side*.20,belly);
  dot(279+side*123,305,21,'#f49672',11);
}
dot(279,293,69,belly,47);
path('M257 273 Q253 257 279 257 Q305 257 301 273 Q295 290 279 290 Q263 290 257 273Z','#32211f');
band('M279 285 V300 M251 297 Q264 314 279 299 Q294 314 307 297',cocoa,6);
const scarf=init();
band('M377 384 Q408 421 384 469',scarfInk,54);
band('M374 386 Q402 424 381 470',scarfTeal,44);
band('M367 437 L404 449',belly,8);
const drape='M152 354 Q279 413 406 354';
band('M152 362 Q279 421 406 362',scarfInk,59);
band(drape,scarfTeal,58);
const leaf=init();
g.save();g.translate(266,113);g.rotate(-.31);
path('M0 0 Q23 -85 150 -45 Q100 42 0 0','#57ab52');
path('M0 0 Q68 -21 150 -45 Q100 42 0 0','#258655');
band('M-19 0 Q-5 5 77 -21','#206e44',8);
g.restore();
let flower=init();g.fillStyle='white';g.fillRect(0,0,600,600)
g.translate(300,300);for(let i=0;i<6;i++){path('M0 -47C-171 -139 -96 -257 0 -257C96 -257 171 -139 0 -47Z','white',ink,10);g.rotate(pi/3)}
dot(0,0,68,ink);dot(0,0,58,gold);dot(-20,-9,6,ink,10);dot(20,-9,6,ink,10);path('M-10 12q10 12 20 0',null,ink,5)
let poster=init();for(let l of [bg,body,face,scarf,leaf])g.drawImage(l,0,0)
Object.assign(window,{bg,body,face,scarf,leaf,flower,poster,init,star,dot,path,grad,ctx:()=>g})
})()
