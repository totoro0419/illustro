(()=>{
let c,g;const init=(w=600,h=600)=>{c=document.createElement('canvas');c.width=w;c.height=h;g=c.getContext('2d',{willReadFrequently:true});g.lineJoin=g.lineCap='round';return c}, ink='#252248',cream='#fff4ce',red='#fc6955',gold='#ffbe4d',pi=Math.PI;
function path(d,f,s,w=4){let p=new Path2D(d);if(f){g.fillStyle=f;g.fill(p)}if(s){g.lineWidth=w;g.strokeStyle=s;g.stroke(p)}}
function dot(x,y,r,f,h=r){g.fillStyle=f;g.beginPath();g.ellipse(x,y,r,h,0,0,2*pi);g.fill()}
function grad(a,b,y=0,z=600){let l=g.createLinearGradient(0,y,0,z);l.addColorStop(0,a);l.addColorStop(1,b);return l}
function star(x,y,r,f,n=4){g.save();g.translate(x,y);let d='';for(let i=0;i<n*2;i++){let a=pi*i/n,r1=i%2?r*.36:r;d+=(i?'L':'M')+r1*Math.sin(a)+' '+(-r1*Math.cos(a))}path(d+'Z',f);g.restore()}
let bg=init();g.fillStyle=grad('#f99079','#ffdb85');g.fillRect(0,0,600,600);dot(300,276,253,cream);for(let [x,y,r] of [[65,126,24],[511,76,15],[549,299,27],[53,348,10],[492,39,6],[90,83,6]])star(x,y,r,'white')
let face=init();path('M42 600Q112 490 229 462L228 378L362 380L371 460Q482 480 564 600','#f59672',ink)
path('M66 600Q100 485 219 457Q307 535 374 454Q505 486 544 600',red,ink)
path('M209 436L306 491L377 432L441 477L365 558L302 507L246 559L146 485Z',cream,ink)
path('M302 499L250 478Q210 516 237 544L298 518L354 546Q380 505 354 479Z','#244a82',ink);dot(300,509,15,gold)
path('M135 203 Q134 59 314 72Q475 85 470 275Q465 377 403 410Q350 448 307 448Q244 446 171 373Z',grad('#ffb299','#ffe6c3',175,363),ink)
for(let x of [231,387]){
dot(x,298,42,'#fffaf0',40);dot(x,296,29,ink,42);dot(x,304,22,grad('#315196','#42e9e6',291,339),31);dot(x,289,13,ink,25);dot(x-11,279,9,'white');star(x+10,314,9,cream)
path('M'+(x-43)+' 289q26 -53 86 -18l-7 6q-55 -25 -79 12',ink,ink,5)
dot(x,352,39,'#ff8d7a66',14);for(let i=-1;i<2;i++)path('M'+(x+10*i)+' 345l-5 10',null,'#ef816e',2)
}
path('M290 383q24 15 44 -4M311 330l-4 7',null,'#a14749',4)
let hair=init();path('M156 466Q110 466 63 425Q116 417 100 245Q92 67 247 42Q276 16 315 35Q500 25 506 233Q507 391 547 416Q509 465 410 453L444 350L409 396Q468 244 365 163Q327 235 244 252L276 202Q234 238 171 264L194 380L157 342Q166 422 200 456Z',grad('#202048','#366baf',45,472),ink,6)
path('M107 306Q130 98 279 73Q164 126 151 287L136 261L126 375ZM303 79Q478 114 482 350Q449 159 303 79M322 117Q272 190 208 208Q281 140 322 117','#457fc1')
path('M91 416Q132 385 136 347L133 411L170 426L145 425L161 447ZM445 434Q475 403 474 343L491 391L498 372L511 422Z','#5ed3db')
path('M310 52Q354 32 388 63M123 221Q167 81 245 79M256 57Q238 20 206 22Q258 9 284 45',null,ink,4)
for(let [x,y,r] of [[431,182,33],[474,215,17],[419,219,9]])star(x,y,r,gold,5)
for(let [x,y,r] of [[135,294,12],[472,264,8],[120,336,5]])star(x,y,r,'#abfbff')
let flower=init();g.fillStyle='white';g.fillRect(0,0,600,600)
g.translate(300,300);for(let i=0;i<6;i++){path('M0 -47C-171 -139 -96 -257 0 -257C96 -257 171 -139 0 -47Z','white',ink,10);g.rotate(pi/3)}
dot(0,0,68,ink);dot(0,0,58,gold);dot(-20,-9,6,ink,10);dot(20,-9,6,ink,10);path('M-10 12q10 12 20 0',null,ink,5)
let poster=init();for(let l of [bg,face,hair])g.drawImage(l,0,0)
Object.assign(window,{bg,face,hair,flower,poster,init,star,dot,path,grad,ctx:()=>g})
})()
