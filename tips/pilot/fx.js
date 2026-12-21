(()=>{
function pixels(c){return c.getContext('2d').getImageData(0,0,c.width,c.height).data}
function out(d,w,h){let c=init(w,h);ctx().putImageData(new ImageData(d,w,h),0,0);return c}
let light=init(),g=ctx()
g.save();g.beginPath();g.arc(300,276,253,0,7);g.clip()
for(let l of [face,hair])g.drawImage(l,0,0)
g.globalCompositeOperation='source-in';path('M-10 0H630V92L0 370Z M0 397L630 119V168L0 446Z M0 460L630 182V196L0 474Z','#ff9061');g.restore()
let s=pixels(light)
window.blend=mode=>{let d=pixels(poster);for(let i=0;i<d.length;i+=4)if(s[i+3])mixTip(d,i,s,.72*s[i+3]/255,{space:'encoded',mode,seed:1},0,0);return out(d,600,600)}
let icon=init();g=ctx()
g.save();g.translate(300,300);g.rotate(-.23);star(0,0,224,'#ff8b32',5);star(0,-10,210,grad('#fff995','#ffb326',-200,130),5)
for(let x of [-43,43]){dot(x,-15,11,'#452543',22);dot(x-3,-23,4,'white');dot(x*1.65,20,19,'#ff845e',10)}
path('M-16 11q16 25 32 0',null,'#452543',8);g.restore()
star(135,128,47,'#77ede4');star(462,432,49,'#77ede4');star(475,92,25,'#ff9cab')
let step=(kind,values)=>({...tipStep(kind),values}),blur=step('gaussian',[10,0]),edge=step('outline',[14,0xffffff,0,100])
window.partial=(strength,mask)=>out(tipFX(pixels(icon),600,600,[edge,{...blur,strength,...(mask?{mask:{shape:"pixels",enabled:true,inverted:false,density:1,x:300,y:0,scaleX:10,scaleY:10,tiles:{"0,0":"ff","-1,0":"00"}}}:{})}],null),600,600)
window.icon=icon;window.fx=a=>out(tipFX(pixels(icon),600,600,a?[edge,blur]:[blur,edge],null),600,600)
let sea=init(960,600);g=ctx()
let seed=52,r=()=>((seed=seed*16807%2147483647)/2147483647)
g.fillStyle=grad('#5156a2','#ffb494',0,252);g.fillRect(0,0,960,600)
dot(643,152,85,'#ffe8a3')
for(let i=0;i<28;i++)dot(r()*960,r()*190,r()*65+8,'#ffd39555',r()*5)
path('M0 119L109 170L224 151L323 173L391 210L520 188L635 222L790 153L960 120V270H0','#8a6999')
path('M0 172L150 210L293 219L323 246L562 245L760 209L960 173V270H0','#504b83')
g.fillStyle=grad('#ff9585','#246494',245,500);g.fillRect(0,245,960,360)
for(let i=0;i<380;i++){let x=r()*960,y=245+r()*255;dot(x,y,r()*27,Math.abs(x-643)<(y-210)*.48?'#ffdd88':'#f4adbe6b',r()*2)}
path('M0 221L194 205L296 209L356 228L427 269H0','#222655')
path('M222 213L239 80H276L293 213Z','#ffefd3');path('M227 175L232 135H282L287 175Z M236 100L239 78H276L279 100Z','#e75251')
path('M257 43L221 64H232V86H282V64H295Z M216 85H299V91H216Z M250 214V190H264V214Z','#25214c');dot(257,73,10,'#ffdd70')
for(let i=0;i<6;i++){let x=389+i*32,y=67+22*Math.sin(i*1.4);path('M'+x+' '+y+'q8 -2 13 6q3 -8 13 -10',null,'#282249',3)}
path('M498 376L548 294L549 376Z M557 317L594 370H557Z','#fff8e1');path('M485 381H610L588 396H507Z M550 381V289H555V381Z','#302853')
for(let i=0;i<120;i++){let x=r()*960,y=440+r()*190+68*Math.sin(x/245);path('M'+x+' '+y+'q-44 82 5 226h22Z',i%2?'#173757':'#14556c');if(i%3){g.save();g.translate(x,y);g.rotate(x);let a=6+r()*12;for(let j=0;j<7;j++){dot(0,a,a*.46,i%4?'#fff6cd':'#ff8273',a);g.rotate(.898)}dot(0,0,a*.56,'#ffb839');g.restore()}}
window.sea=sea;window.lens=(z,n=6)=>out(tipFX(pixels(sea),960,600,[step('lens',[18,z,17,n,0])],null),960,600)
})()
