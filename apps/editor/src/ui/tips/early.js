// Visual explanations after the editor captures. Geometry is illustrative, not pixel benchmarks.
export function prepare(id){
 const textures=[];
 return (g,t,gesture)=>{
  g.save()
  const ink='#242444',sky='#92dbe3',blue='#515bd9',teal='#209b9a',gold='#ffbb43',red='#ef7458',cream='#fff4d6',pale='#e4e6f5',white='#fff',pink='#ff2d8c',tau=2*Math.PI
  const mix=(a,b,u)=>a+(b-a)*u
  const ramp=(start,d)=>Math.max(0,Math.min(1,(t-start)/d))
  const ease=u=>u*u*(3-2*u)
  const phase=(a,d)=>ease(ramp(a,d))
  const xform=(x,y,s,f,r=0)=>{g.save();g.translate(x,y);g.rotate(r);g.scale(s,s);f();g.restore()}
  const alpha=(a,f)=>{g.save();g.globalAlpha*=a;f();g.restore()}
  const shade=(c,w=0)=>{if(w){g.strokeStyle=c;g.lineWidth=w;g.stroke()}else{g.fillStyle=c;g.fill()}}
  const box=(x,y,w,h,c,r=0,s=0)=>{g.beginPath();g.roundRect(x,y,w,h,r);shade(c,s)}
  const circle=(x,y,r,c,s=0,b=r)=>{g.beginPath();g.ellipse(x,y,r,b,0,0,tau);shade(c,s)}
  const line=(x,y,X,Y,c,w)=>{g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);shade(c,w)}
  const path=(d,c,w=0)=>{let p=new Path2D(d);if(w){g.lineWidth=w;g.strokeStyle=c;g.stroke(p)}else{g.fillStyle=c;g.fill(p)}}
  const dash=(f,c=[10,10])=>{g.save();g.setLineDash(c);g.lineDashOffset=-t*19;f();g.restore()}
  const text=(s,x,y,size=30,c=ink)=>{g.fillStyle=c;g.font='700 '+size+'px "Noto Sans CJK JP",sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(s,x,y)}
  const tag=(s,x,y,on=true,size=27)=>{let w=Array.from(s).reduce((w,ch)=>w+size*(ch.charCodeAt(0)>255?1:.61),50);box(x-w/2,y-28,w,56,on?ink:pale,28);text(s,x,y,size,on?white:ink)}
  const clip=(f,fn)=>{g.save();g.beginPath();f();g.clip();fn();g.restore()}
  const actions=[]
  const click=(a,x,y)=>{actions.push([a,a+.2,[x,y]]);return t>a+.09}
  const drag=(a,d,p)=>{actions.push([a,a+d,p]);return phase(a,d)}
  const seg=(x,y,X,Y)=>u=>[mix(x,X,u),mix(y,Y,u)]
  const sweep=(p,v,c,width,n=210)=>{
    if(!v)return
    g.fillStyle=c
    for(let i=0;i<=n*v;i++){let u=i/n;let a=p(u),r=typeof width==='function'?width(u):width;g.beginPath();g.arc(...a,Math.max(.2,r/2),0,tau);g.fill()}
  }
  // Cache static stroke textures and reveal them with one clip.
  const swatch=(key,x,y,w,h,render)=>{
    if(!textures[key]){
      const tile=textures[key]=document.createElement('canvas')
      tile.width=w;tile.height=h
      const out=g;g=tile.getContext('2d');g.translate(-x,-y)
      render();g=out
    }
    g.drawImage(textures[key],x,y)
  }
  const knob=(x,y,len,u,c=blue)=>{line(x,y,x+len,y,pale,10);line(x,y,x+len*u,y,c,10);circle(x+len*u,y,16,c);circle(x+len*u,y,8,white)}
  const slider=(x,y,len,a,d,v0=0,v1=1)=>{let u=mix(v0,v1,drag(a,d,seg(x+len*v0,y,x+len*v1,y)));knob(x,y,len,u);return u}
  const aside=(label,y,a,v0=.1,v1=.8)=>{text(label,763,y-55);return slider(637,y,252,a,.94,v0,v1)}
  const star=(x,y,r,c,n=5)=>{g.beginPath();for(let i=0;i<n*2;i++){let a=i*Math.PI/n,rr=i%2?r*.51:r;g.lineTo(x+rr*Math.sin(a),y-rr*Math.cos(a))}g.closePath();shade(c)}
  const leaf=(x,y,r,c,a)=>xform(x,y,r,()=>path('M-1 0Q-.2 -1 1 0Q.2 1 -1 0',c),a)
  const head=(x,y,s,c=gold,ears=c,nose=ink)=>xform(x,y,s,()=>{
    circle(-91,-81,42,ears);circle(91,-81,42,ears)
    circle(-91,-81,24,ink);circle(91,-81,24,ink)
    circle(0,0,141,c,0,112)
    for(let j of [-1,1]){xform(j*60,-5,1,()=>circle(0,0,46,ink,0,28),j*.42);circle(j*49,-8,7,white);circle(j*91,35,13,red,0,7)}
    circle(0,37,50,cream,0,36);circle(0,24,14,nose,0,10);path('M0 27V40Q-9 51 -18 42M0 40Q9 51 18 42',ink,4)
  })
  const gradient=(x,y,X,Y,colors)=>{let gr=g.createLinearGradient(x,y,X,Y);colors.forEach((c,i)=>gr.addColorStop(i/(colors.length-1),c));return gr}
  const grid=(x,y,w,h,s=24)=>{box(x,y,w,h,white);for(let j=0;j<h/s;j++)for(let i=j%2;i<w/s;i+=2)box(x+i*s,y+j*s,Math.min(s,w-i*s),Math.min(s,h-j*s),'#e3e5ed')}
  const wave=(x,y,w,h)=>u=>[x+w*u,y-h*Math.sin(tau*u)]
  const arch=(x,y,w,h)=>u=>[x+w*u,y-h*Math.sin(Math.PI*u)]
  g.lineJoin=g.lineCap='round'
  box(0,0,960,600,'#f7f7f5')
  let seed=439
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  switch(id){
  case 4:{
    const v=click(1.4,722,254)
    tag('この筆を取り出す',722,254,v)
    const w=u=>6+52*Math.sin(Math.PI*u)**2
    sweep(wave(100,219,410,72),1,teal,w)
    sweep(wave(593,375,260,41),1,v?teal:ink,v?u=>w(u)*.75:8)
    const p=wave(100,433,410,72)
    sweep(p,drag(2.72,2.03,p),teal,w)
    break}
  case 5:{
    const v=click(1.18,702,128)
    tag('線から定規を作成',702,128,v)
    line(155,444,366,362,ink,15)
    if(v)dash(()=>line(44,487,918,147,blue,4))
    let p=seg(406,346,831,181)
    const f=drag(2.44,2.27,u=>[p(u)[0],p(u)[1]+14*Math.sin(19*u)])
    if(f>0)line(406,346,...p(f),teal,15)
    break}
  case 7:{
    const selected=click(1.45,480,483);const end=click(3.35,726,483)
    const i=end?2:selected?1:0
    for(let j=0;j<5;j++){box(117+145*j,151,145,174,(i===0?j===0:i===1?j===0||j===4:j>=1&&j<=3)?gold:white);box(117+145*j,151,145,174,ink,8,7)}
    dash(()=>{g.beginPath();g.ellipse(480,239,319,159,0,0,tau);shade(blue,6)})
    circle(161,239,12,blue)
    ;['一面','横切り','囲い'].forEach((s,j)=>tag(s,234+246*j,483,j===i))
    break}
  case 8:{
    const filled=click(.49,212,294),sel=click(1.66,770,177)
    const moveEnabled=click(2.63,770,285),p=seg(202,311,134,239),f=drag(3.15,1.52,p)
    const move=()=>{g.beginPath();g.moveTo(115,369);g.lineTo(483,369);g.lineTo(401,471);g.lineTo(195,471);g.closePath()}
    box(64,375,526,144,sky);move();shade(ink)
    line(294,101,294,370,ink,9)
    path('M281 126L281 347H102Z',filled?red:white);path('M281 126L281 347H102Z',ink,7)
    path('M309 126V347H479Z',gold);path('M309 126V347H479Z',ink,7)
    if(sel&&!f)dash(()=>path('M277 116L277 350H94Z',blue,5))
    tag('範囲にする',770,177,sel)
    if(sel)tag('移動・変形',770,285,moveEnabled)
    if(f){path('M278 137V342H111Z',white);xform(-f*68,-f*72,1,()=>{path('M278 137V342H111Z',red);dash(()=>path('M278 137V342H111Z',blue,4))})}
    break}
  case 9:{
    const colors=['#4353a5','#b27eaf','#ffae71','#ffcf79',sky,teal]
    const p=seg(236,112,236,423),u=drag(.36,1.94,p)
    clip(()=>g.roundRect(73,82,335,360,22),()=>{
      colors.forEach((c,i)=>box(73,82+60*i,335,61,c))
      circle(338,257,43,cream)
      box(73,322,335,30,sky)
      for(let i=0;i<5;i++)line(309+i*5,337+17*i,372-i*6,337+17*i,white,5)
    })
    dash(()=>line(...p(0),...p(u),white,5))
    colors.forEach((c,i)=>{if(u>=i/5)circle(106+i*53,503,22,c)})
    const on=click(2.66,695,500)
    tag('色を流す',695,500,on)
    const v=drag(3.47,1.46,seg(697,108,697,406))
    circle(697,257,177,v?gradient(697,108,697,108+298*v,colors):white)
    if(v){line(697,108,697,108+298*v,ink,3);for(const y of [108,108+298*v]){circle(697,y,10,white);circle(697,y,10,ink,3)}}
    break}
  case 10:{
    const show=click(1.41,223,472)
    tag('履歴ブラシを使う',223,472,show)
    head(223,253,1, gold);leaf(223,130,65,teal,-.33)
    head(689,307,1.6,red,red)
    const p=seg(553,184,827,105)
    const u=drag(2.63,1.89,p)
    if(u)clip(()=>g.roundRect(515,59,340*u,159,38),()=>leaf(689,117,100,teal,-.33))
    break}
  case 11:{
    const ns=['Gペン','丸ペン','ミリペン','細線ペン']
    // 33 alpha-integrated transverse widths per line, measured in the editor's
    // cpuReference brush preview at 4× default diameters, 65 pen samples over
    // the wave below, t=10*i ms, pressure=.18+.76*sin(π*i/64), seed [371,552].
    const widths=[
      [1.3,7.3,10.6,14.2,17.4,20.9,24.5,27.9,31.2,34.2,36.3,37,37.7,38.1,38.5,38.7,38.8,38.8,38.6,38.2,37.7,37.2,36.4,34.7,31.7,28.6,25.2,21.6,18,14.8,11.3,8,0],
      [2.2,2.9,3.8,4.7,5.5,6.4,7.3,8.2,9,9.7,10.3,10.5,10.6,10.8,10.9,10.9,10.9,10.9,10.9,10.7,10.6,10.5,10.3,9.9,9.2,8.4,7.6,6.7,5.8,4.9,4,3.1,1.8],
      [5.8,6.3,6.3,6.5,6.3,6.2,6.6,6.1,6.6,6.4,6.1,6.7,6.6,6.3,6.3,6.2,6.3,6.3,6.3,6.5,6.3,6.2,6.6,6.1,6.6,6.4,6.1,6.7,6.6,6.3,6.3,6.2,5.6],
      [1.1,1.5,1.9,2.4,2.7,3.1,3.4,3.7,4,4.3,4.5,4.6,4.6,4.6,4.7,4.7,4.7,4.7,4.7,4.6,4.6,4.5,4.5,4.3,4.1,3.8,3.5,3.2,2.8,2.4,2,1.6,0.7]
    ].map(values=>u=>{const x=u*32,l=Math.floor(x);return mix(values[l],values[Math.min(32,l+1)],x-l)})
    ns.forEach((n,i)=>{let y=102+i*129;const p=wave(292,y,550,41)
      text(n,152,y,30,t>.22+i*1.28?ink:'#a2a3ae')
      const u=drag(.22+i*1.28,.92,p)
      if(u>0)clip(()=>g.rect(280,y-64,12+552*u,128),()=>swatch(i,280,y-64,568,128,()=>sweep(p,1,ink,widths[i],420)))
    });break}
  case 13:{
    const rough=drag(.42,1.43,u=>[460+167*Math.cos(tau*u),305+168*Math.sin(tau*u)])
    const fill=drag(2.34,1.26,u=>[321+294*u,303+92*Math.sin(u*25)])
    const shadow=drag(4,.94,seg(405,414,576,358))
    if(rough>0)clip(()=>{g.moveTo(460,305);g.arc(460,305,200,0,rough*tau);g.closePath()},()=>swatch(0,280,125,360,360,()=>{
      for(let j=0;j<4;j++)alpha(.29,()=>sweep(u=>[460+(166+4*Math.sin(18*u+j*2))*Math.cos(tau*u),305+(166+6*Math.cos(16*u-j))*Math.sin(tau*u)],1,ink,3,440))
    }))
    clip(()=>g.arc(460,305,164,0,tau),()=>{
      box(296,141,328*fill,328,gold)
      const sh=g.createRadialGradient(386,221,118,386,221,261)
      sh.addColorStop(0,'#ee653000');sh.addColorStop(1,red)
      alpha(shadow,()=>box(296,141,328,328,sh))
    })
    leaf(515,129,78,teal,-.51)
    if(fill===1){circle(396,302,9,ink);circle(517,302,9,ink);path('M436 332Q461 355 486 332',ink,6)}
    ;['鉛筆','マーカー','エアブラシ'].forEach((s,i)=>tag(s,208+i*273,530,t>=[0,2.24,3.8][i]&&t<[2.24,3.8,7][i]))
    break}
  case 14:{
    const change=click(4.05,475,521)
    tag('背景色',475,521,change)
    ;['消しゴム','エア消しゴム','白'].forEach((s,i)=>{
      const x=188+292*i
      text(s,x,100);box(x-115,152,230,284,teal,15)
      const p=seg(x-54,356,x+54,230),u=drag(.29+1.17*i,.85,p)
      let col=i===2||!change?white:gold
      if(u)line(...p(0),...p(u),col,i===1?2:74)
      if(i===1&&u)for(let j=1;j<=26;j++)alpha(.083,()=>line(...p(0),...p(u),col,127-j*4.5))
    });break}
  case 15:{
    // The opacity cap applies to one stroke, flow accumulates within it.
    ;['不透明度 40%','強さ 10%'].forEach((name,i)=>{
      const x=259+440*i
      text(name,x,104);grid(x-180,168,360,294,21)
      const p=u=>[x-115*Math.cos(3*Math.PI*u),209+206*u]
      const f=drag(.37+i*2.34,2.1,p)
      g.beginPath();for(let j=0;j<=140*f;j++)g.lineTo(...p(j/140))
      if(i===0)alpha(.4,()=>shade(blue,108))
      else{
        for(let j=0;j<=41*f;j++)alpha(.1,()=>circle(...p(j/41),54,blue))
      }
    });break}
  case 16:{
    const p=wave(84,177,735,63),jiggle=u=>13*Math.sin(133*u)+6*Math.cos(210*u)
    let trace=u=>[p(u)[0],p(u)[1]+jiggle(u)]
    sweep(trace,drag(.18,1.42,trace),ink,8,680)
    text('補正',317,305)
    const k=slider(407,305,269,2,.72,0,.83)
    const a=u=>[trace(u)[0],trace(u)[1]+249]
    const b=u=>[a(u)[0],a(u)[1]-jiggle(u)*k]
    const f=drag(3.22,1.69,a)
    sweep(a,f,'#ccd2e5',6,636);sweep(b,f,blue,12,574)
    break}
  case 17:{
    const f=drag(.73,1.07,seg(231,284,231,200))
    const c=u=>u+.298*f*Math.sin(Math.PI*u)
    line(92,142,92,425,ink,4);line(92,425,370,425,ink,4)
    text('筆圧',230,482);text('太さ',92,89,26)
    dash(()=>line(92,425,370,142,'#c5c7de',4))
    sweep(u=>[92+278*u,425-283*c(u)],1,blue,6)
    circle(231,425-283*c(.5),12,blue)
    text('弱',493,125,25);text('強',866,125,25)
    sweep(seg(497,230,866,230),1,ink,u=>10+90*u)
    const p=seg(497,387,866,387)
    sweep(p,drag(2.55,2.23,p),blue,u=>10+90*c(u))
    break}
  case 18:{
    const a=aside('入り',198,.45,0,.64),b=aside('抜き',339,1.96,0,.76)
    const curve=wave(83,326,465,88)
    sweep(curve,1,'#dadcec',54)
    const v=drag(3.24,1.64,curve)
    sweep(curve,v,ink,u=>2+52*Math.min(1,u/(.01+.48*a),(1-u)/(.01+.48*b)))
    break}
  case 19:{
    const flat=click(1.49,772,379)
    circle(772,186,51,ink)
    xform(772,379,1,()=>circle(0,0,68,flat?teal:ink,0,19),-.68)
    if(flat)circle(772,379,87,teal,4)
    const p=wave(100,189,445,71),q=wave(100,404,445,71)
    sweep(p,drag(.17,1.14,p),ink,32)
    const v=drag(2.52,2.17,q)
    for(let j=0;j<228*v;j++)xform(...q(j/228),1,()=>circle(0,0,35,teal,0,10),-.68)
    break}
  case 20:{
    const a=click(.42,147,147)
    leaf(147,146,53,teal,-.45)
    if(a)circle(147,147,75,teal,4)
    text('間隔',388,100)
    const spacing=slider(285,149,218,1.14,.85,.19,.86)
    text('散布',702,100)
    const scatter=slider(589,149,218,2.2,.76,.01,.8)
    const p=arch(89,440,767,99),v=drag(3.46,1.7,p)
    sweep(p,1,'#cadae1',3)
    const count=Math.round(43-25*spacing)
    for(let i=0;i<=count*v;i++){
      let [x,y]=p(i/count)
      leaf(x,y+scatter*(rnd()-.5)*226,27+13*rnd(),[teal,'#8ba942','#22717c'][i%3],rnd()*3-1.5)
    }
    break}
  case 21:{
    const fine=click(.56,214,473),coarse=click(2.88,702,473)
    for(let i=0;i<2;i++){
      let x=250+460*i
      tag(['紙','粒状'][i],x,474,i===0?fine&&!coarse:coarse)
      const p=seg(x-139,220,x+140,275)
      const v=drag(1.01+i*2.46,1.53,p)
      clip(()=>g.roundRect(x-166,125,332*v,241,24),()=>{
        // Cache the paper grain once per swatch. Only the reveal advances.
        if(!textures[i]){
          const out=g
          const tile=textures[i]=document.createElement('canvas')
          tile.width=332;tile.height=241;g=tile.getContext('2d')
          g.lineJoin=g.lineCap='round';g.translate(166-x,-125)
          box(x-166,125,332,241,i===0?blue:teal)
          for(let j=0;j<(i?1410:2170);j++){
            const X=x-166+rnd()*332,Y=125+rnd()*241,r=rnd()
            alpha(.13+.59*r,()=>i?circle(X,Y,.3+2.39*r,white):line(X,Y,X+6,Y-3,white,1.1))
          }
          g=out
        }
        g.drawImage(textures[i],x-166,125)
      })
    }
    break}
  case 22:{
    text('ペンの速さ',326,115)
    text('太さ',619,115)
    line(449,116,523,116,teal,6);path('M505 99L523 116L505 133',teal,6)
    const a=wave(115,305,722,58),p=u=>a(.5-.5*Math.cos(Math.PI*u))
    const f=drag(.64,4.2,p)
    sweep(p,f,ink,u=>8+73*Math.pow(Math.sin(u*Math.PI),3),480)
    ;['遅い','速い','遅い'].forEach((s,i)=>text(s,134+i*342,476,29,Math.abs(f-.5*i)<.24?teal:'#9499b6'))
    break}
  case 23:{
    const b=click(2.58,716,492)
    for(let i=0;i<2;i++){
      let x=248+i*457,y=260
      const draw=()=>{head(x,y,1.12);leaf(x+30,y-133,73,teal,-.36)}
      const p=seg(x-178,y+71,x+179,y-75)
      const f=drag(.29+i*3,1.48,p)
      if(!i)draw()
      if(f)line(...p(0),...p(f),blue,82)
      if(i)draw()
      tag(i?'背面':'通常',x,492,i?b:!b)
    }
    break}
  case 24:{
    box(82,72,797,230,white,16)
    const m=wave(159,187,630,46)
    const v=drag(.18,1.21,m)
    const a=slider(342,390,380,2.11,.95,.06,.78)
    text('補正',234,390)
    let w=u=>[m(u)[0],m(u)[1]+(1-a)*13*Math.sin(125*u)]
    sweep(w,v,ink,u=>11+12*Math.sin(u*8)**2,540)
    const paint=click(4.04,481,502)
    tag('ブラシ',481,502,paint)
    if(paint){sweep(u=>[m(u)[0],w(u)[1]+32],phase(4.33,1.24),teal,11)}
    break}
  case 25:{
    const edit=click(.91,696,153),save=click(2.42,688,309),pick=click(4.32,668,435)
    text('標準',225,102)
    const p=wave(97,194,272,40)
    sweep(p,1,ink,35)
    tag('先端',689,151,edit)
    if(edit)star(796,150,35,gold)
    tag('自作に保存',689,309,save)
    const row=u=>[p(u)[0],p(u)[1]+221]
    if(edit){for(let i=0;i<8;i++)star(...row(i/7),22,gold)}
    if(save){text('自作',225,313);tag('自作',688,432,pick)}
    if(pick)for(let i=0;i<6*phase(4.63,.99);i++)star(558+53*i,522,18,gold)
    break}
  case 27:{
    const p=wave(111,340,740,55)
    const v=drag(.14,1.2,p),e=drag(2.16,1.06,seg(422,441,512,222))
    grid(68,208,821,260,22)
    sweep(p,v,teal,47)
    const key=t>1.81&&t<3.56
    tag('E',486,106,key,34)
    if(e)clip(()=>g.roundRect(68,208,821,260,1),()=>{
      g.save();g.beginPath();let x=422+90*e,y=441-219*e
      g.moveTo(387,427);g.lineTo(x-35,y-14);g.lineTo(x+35,y+14);g.lineTo(457,455);g.clip()
      grid(68,208,821,260,22);g.restore()
    })
    const m=u=>[378+178*u,340-55*Math.sin((267+178*u)/740*tau)]
    sweep(m,drag(3.96,1.23,m),teal,47)
    break}
  case 28:{
    circle(464,310,216,cream)
    let p=u=>[464+216*Math.cos(tau*u),310+216*Math.sin(tau*u)]
    let f=drag(.19,1.09,p)
    dash(()=>{g.beginPath();g.arc(464,310,216,0,tau*f);shade(ink,5)})
    const guide=click(1.75,812,106)
    tag('平行線',812,106,guide)
    for(let j=0;j<4;j++){
      let m=seg(118,304+j*79,813,75+j*79)
      if(guide)dash(()=>line(...m(0),...m(1),'#9ab3d4',3))
      const v=drag(2.36+j*.71,.52,m)
      if(v)clip(()=>g.arc(464,310,212,0,tau),()=>line(...m(0),...m(v),[teal,red,gold,blue][j],49))
    }
    break}
  case 29:{
    const start=18
    const hue=start+135*drag(.52,1.69,seg(264,389,483,389))
    const slide=drag(2.77,1.61,seg(324,255,451,240))
    const ring=(offset,count,depth)=>{
      for(let j=offset;j<offset+count;j++){
        const a=j*tau/192,b=(j+1.2)*tau/192
        const h=(hue+360*j/192+270)%360
        const point=(r,rx,ry,v=0)=>g.lineTo(350+rx*Math.cos(r),300+ry*Math.sin(r)+v)
        g.beginPath()
        point(a,270,95);point(b,270,95)
        if(depth){point(b,270,95,23);point(a,270,95,23)}
        else {point(b,180,57);point(a,180,57)}
        g.closePath();shade('hsl('+h+',92%,'+(depth?40:54)+'%)')
      }
    }
    ring(96,96,false)
    const pure='hsl('+hue+',100%,50%)'
    xform(350,300,1,()=>{
      box(-130,-130,260,260,pure)
      box(-130,-130,260,260,gradient(-130,0,130,0,['#fff','#ffffff00']))
      box(-130,-130,260,260,gradient(0,130,0,-130,['#000','#00000000']))
    },Math.PI/4)
    ring(0,96,true);ring(0,96,false)
    path('M337 429L350 414L363 429Z',ink)
    const x=-26+127*slide,y=-45-15*slide
    circle(350+x,300+y,12,ink,7);circle(350+x,300+y,12,white,4)
    const S=(130+(x+y)/Math.SQRT2)/260,V=(130+(x-y)/Math.SQRT2)/260
    const rgb=[5,3,1].map(n=>{const k=(n+hue/60)%6;return Math.round(255*V*(1-S*Math.max(0,Math.min(k,4-k,1))))})
    const hex='#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('').toUpperCase()
    circle(775,271,95,hex)
    text(hex,775,426)
    break}
  case 31:{
    const a=aside('色',220,.76,1,.5),b=aside('筆',404,2.75,1,.5)
    grid(79,89,470,422,24)
    circle(257,294,130,gold)
    alpha(a*b,()=>circle(363,294,130,blue))
    text(Math.round(a*100)+'%',762,264,23)
    text(Math.round(b*100)+'%',762,448,23)
    text(Math.round(a*b*100)+'%',309,548,32)
    break}
  case 32:{
    const colors=[teal,gold,red,ink,blue]
    const v=click(1.04,694,139)
    const draw=drag(2.3,1.6,u=>[641+86*u,381+20*Math.sin(Math.PI*u)])
    text('最近の色',187,135)
    colors.forEach((c,i)=>{circle(352+i*114,139,38,c);if(i===3&&v)circle(352+i*114,139,48,c,4)})
    for(let i=0;i<3;i++){
      const x=236+i*224
      box(x-94,246,188,267,[teal,red,gold][i],88)
      const color=ink
      for(let j of [-1,1])circle(x+31*j,336,11,ink)
      const p=u=>[x-43+86*u,381+20*Math.sin(Math.PI*u)]
      if(i<2||draw)sweep(p,i===2?draw:1,color,12)
    }
    break}
  case 33:{
    const avg=click(2.27,734,210)
    const p=seg(286,296,333,296),v=drag(3.3,1.33,p)
    const l='#2c7fad',r='#ffbd4e',col=avg?(v>.5?'#aba474':'#809887'):l
    for(let j=0;j<9;j++)for(let i=0;i<9;i++)box(75+47*i,86+47*j,45,45,i<5?l:r,3)
    const x=75+47*(v>.5?5:4)
    const w=avg?94:0
    box(x-w,274-w,45+2*w,45+2*w,ink,4,8)
    box(x-w,274-w,45+2*w,45+2*w,white,4,4)
    tag('1画素',727,115,!avg);tag('5×5画素の平均',727,210,avg)
    circle(727,389,95,col)
    break}
  case 35:{
    const next=click(.83,225,454)
    const applied=click(2.04,365,234)
    const c=applied?'#4abadf':'#df6f4a'
    tag('補色',227,453,next)
    circle(142,234,83,'#df6f4a')
    if(next){circle(365,234,83,'#4abadf');if(applied)circle(365,234,94,ink,4)}
    circle(685,289,180,cream)
    circle(685,294,138,'#df6f4a')
    const p=seg(555,362,815,227),v=drag(3.04,1.32,p)
    if(v)clip(()=>g.arc(685,294,138,0,tau),()=>line(...p(0),...p(v),c,85))
    box(570,494,115,42,'#848484')
    if(next)box(685,494,115,42,'#a5a5a5')
    break}
  case 36:{
    const a=slider(98,462,425,.88,1.48,1,.28)
    const v=click(3.25,721,466)
    tag('色域マスクを保存',721,466,v)
    for(let i=0;i<100;i++){
      const x=84+i*4.6
      const c='hsl('+i*3.6+',70%,50%)'
      box(x,111,5,235,Math.abs(i-50)<=50*a?c:'#c5c5c8')
    }
    box(84,111,460,235,gradient(0,111,0,346,['#ffffffdb','#ffffff00','#000000bc']))
    text('色相の幅',306,409)
    for(let i=0;i<5;i++)circle(690+(i%2)*81,132+47*i,46,'hsl('+(180+(i-2)*63*a)+',65%,'+(38+i*7)+'%)')
    break}
  case 37:{
    const enabled=click(.62,711,164),proof=click(2.12,725,309),original=click(4.44,724,454)
    tag('範囲外をピンクで強調',718,164,enabled,23)
    tag('出力先の色を確認',718,309,proof&&!original)
    tag('元の色',718,454,original)
    const c=enabled&&proof&&!original?pink:'#07e0ff'
    clip(()=>g.roundRect(75,93,425,415,20),()=>{
      box(75,93,425,415,ink)
      for(let i=0;i<20;i++)circle(78+rnd()*420,95+rnd()*261,1+rnd()*3,white)
      circle(347,252,102,c)
      path('M75 383L173 207L366 482L486 252L540 407V510H75Z',blue)
      path('M75 454L283 320L482 446L548 303V515H75Z',teal)
      star(157,163,35,c)
    })
    text('出力例',286,543,23)
    break}
  case 39:{
    const leak=click(.59,296,281),seal=click(2.07,764,324),again=click(3.51,298,293)
    tag('隙間を閉じる',765,217,seal)
    tag('幅を指定',764,324,seal)
    box(63,66,470,465,leak&&!seal?sky:white,16)
    circle(295,298,161,again||leak&&!seal?sky:white)
    g.beginPath();g.arc(295,298,161,.09,tau-.09);shade(ink,12)
    if(seal&&!again)dash(()=>line(456,278,456,318,pink,6),[3,6])
    circle(456,298,51,blue,5)
    break}
  case 40:{
    const step=click(1.42,852,297),step2=click(3.14,852,297)
    let n=step2?2:step?1:0
    text('塗りの拡張',756,198);text(n+' px',732,295,39)
    circle(852,296,35,ink);text('＋',852,296,29,white)
    box(57,69,480,460,white,19)
    clip(()=>g.roundRect(57,69,480,460,19),()=>{
      for(let j=0;j<23;j++)for(let i=0;i<24;i++){
        let d=i+Math.round(8*Math.cos(.132*j))+j
        box(57+20*i,69+20*j,20,20,d<18+n?red:d>=20&&d<=22?ink:white)
      }
      for(let j=0;j<=23;j++)line(57,69+j*20,537,69+j*20,'#0000001f',1)
      for(let i=0;i<=24;i++)line(57+i*20,69,57+i*20,529,'#0000001f',1)
    })
    text('拡大',296,559,26)
    break}
  case 41:{
    const choose=click(.71,730,148),under=click(1.92,730,312),paint=click(3.15,275,307)
    tag('参照する絵',730,148,choose)
    tag('下の新しいレイヤー',730,312,under,23)
    const drop=phase(3.98,1.06)
    const outline=(c=null)=>{
      const h='M119 277L282 135L445 277V454H119Z'
      if(c)path(h,c)
      else{path(h,ink,11);box(251,344,60,110,ink,4,9);circle(282,245,29,ink,8)}
    }
    xform(0,drop*70,1,()=>{if(paint){outline(gold);box(251,344,60,110,white);circle(282,245,29,white)}})
    xform(0,-drop*65,1,()=>outline())
    if(paint){line(613,424,657,424,ink,9);text('線画',748,424,25);line(613,488,657,488,gold,14);text('色',748,488,25)}
    break}
  case 42:{
    const p=wave(105,305,750,51)
    const u=drag(.31,1.91,p)
    const erase=click(2.84,480,500)
    const m=v=>p(1-v*.42)
    const v=drag(3.75,1.39,m)
    tag('指定部分を透明にする',480,500,erase)
    for(let i=0;i<12;i++){
      const x=83+i*66,y=p(i/11)[1]
      const clear=erase&&i>=11*(1-v)-.16&&v>0
      const fill=u*11+.14>=i&&u>0&&!clear
      if(clear)clip(()=>g.roundRect(x,y-93,63,186,31),()=>grid(x,y-93,63,186,12))
      box(x,y-93,63,186,fill?teal:clear?'#ffffff00':white,31)
      box(x,y-93,63,186,ink,31,7)
    }
    if(t<2.5)dash(()=>{g.beginPath();for(let i=0;i<=100*u;i++)g.lineTo(...p(i/100));shade(blue,5)})
    if(erase)text('透明',731,120,25)
    break}
  case 43:{
    const inspect=click(.67,732,175),pick=click(2.23,732,297),ok=click(3.64,732,421)
    tag('線画を解析・更新',732,175,inspect,24)
    tag('次の隙間候補',732,297,pick)
    tag('この接続を採用',732,421,ok)
    const u=phase(2.35,.73)
    clip(()=>g.roundRect(64,74,484,452,19),()=>{
      box(64,74,484,452,white)
      xform(301-322*u,301,1+1.2*u,()=>{
        if(ok)circle(0,0,150,cream)
        g.beginPath();g.arc(0,0,150,.1,tau-.1);shade(ink,8)
        path('M-93 0H-40M40 0H93M-34 64Q0 98 34 64',ink,8)
        if(inspect){line(150,-12,150,12,ok?teal:pink,7);circle(150,0,36,ok?teal:pink,2)}
      })
    })
    break}
  case 44:{
    const split=click(.68,739,194),p=seg(288,116,288,484),v=drag(1.46,1.35,p)
    const done=click(3.18,742,311),a=click(3.91,226,311),b=click(4.83,385,311)
    tag('境界線を足す',740,194,split)
    tag('線画領域を確定・保存',740,311,done,22)
    clip(()=>g.arc(288,300,185,0,tau),()=>{
      box(103,115,185,370,a?teal:white)
      box(288,115,185,370,b?gold:white)
    })
    circle(288,300,185,ink,10)
    if(!done&&v)dash(()=>line(...p(0),...p(v),pink,6))
    break}
  case 45:{
    const show=click(.68,744,115),holes=click(2.43,740,337),save=click(4.26,741,467)
    tag('線画を解析・更新',742,115,show,25)
    tag('色分け',741,224,show&&!holes)
    tag('囲まれた穴',741,337,holes)
    tag('線画領域を確定・保存',741,467,save,22)
    const cols=[red,gold,teal,sky,blue,'#b488ce']
    const fan=(n,c)=>{
      g.beginPath();g.arc(290,301,199,n*Math.PI/3,(n+1)*Math.PI/3);g.arc(290,301,74,(n+1)*Math.PI/3,n*Math.PI/3,true);g.closePath()
      shade(c);shade(ink,8)
    }
    cols.forEach((c,i)=>fan(i,show?(holes?cream:c):white))
    circle(290,301,74,holes?pink:white);circle(290,301,74,ink,8)
    break}
  case 46:{
    const update=click(1.36,732,162),compare=click(3.05,732,291),back=click(4.61,732,291)
    tag('線画を解析・更新',732,162,update,25)
    tag('比較する解析結果を表示',732,290,compare&&!back,22)
    const old=!update||compare&&!back
    text(old?'前の解析':'今回の解析',293,86,28)
    const sail='M270 134L90 384H270Z'
    path(sail,old?gold:cream);path(sail,ink,8)
    path('M301 180L447 384H301Z',teal);path('M301 180L447 384H301Z',ink,8)
    path('M77 419H482L404 502H157Z',blue);path('M77 419H482L404 502H157Z',ink,8)
    if(!old){line(159,283,188,247,'#f7f7f5',18);circle(173,264,48,pink,6);text('外側',733,432,27,pink)}
    break}
  case 48:{
    const colors=[red,teal,gold]
    const on=click(.34,479,82)
    tag('色指示を描く',479,82,on)
    const fill=click(3.62,334,506),apply=click(4.78,710,506)
    tag('色指示で塗る候補を作る',334,506,fill,23)
    tag('候補を適用',710,506,apply,24)
    colors.forEach((c,i)=>{
      const x=239+i*240
      circle(x,288,111,fill?c:white);circle(x,288,111,ink,8)
      const p=seg(x-41,308,x+41,261),v=drag(1.15+.84*i,.41,p)
      const chosen=click(.77+.84*i,x,143)
      circle(x,143,15,c)
      if(chosen&&t<1.61+.84*i)circle(x,143,22,ink,3)
      if(v&&!fill)line(...p(0),...p(v),c,21)
    })
    break}
  case 49:{
    const on=click(1.18,733,336),swap=click(2.73,723,476),paint=click(3.76,273,332)
    const c=paint?teal:gold
    const fruit=(inkOnly=false)=>{
      circle(0,22,147,inkOnly?ink:c,inkOnly?10:0)
      if(inkOnly){path('M-16 -124Q-8 -160 21 -178',ink,10);leaf(53,-150,56,ink,.28);circle(-46,18,9,ink);circle(46,18,9,ink);path('M-19 48Q0 74 19 48',ink,7)}
    }
    xform(289,304,1.21,()=>{fruit();fruit(true)})
    ;['線画','下塗り'].forEach((s,j)=>{
      const y=176+j*160
      box(574,y-65,320,130,j===Number(on)?pale:white,9)
      xform(654,y,.3,()=>fruit(j===0))
      text(s,786,y)
    })
    ;[gold,teal,red].forEach((k,j)=>circle(639+84*j,476,28,k))
    circle(swap?723:639,476,36,ink,3)
    break}
  }
  if(actions.length)gesture(t,actions.sort((a,b)=>a[0]-b[0]),.39)
  g.restore()
};

}
