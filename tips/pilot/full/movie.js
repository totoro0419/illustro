// Intro frames register the highlighted element to the actual captured viewport.
// Slides and the demo use the pilot's pointer timing and anchored hotspot.
(()=>{
 const target=()=>Object.assign(document.createElement('canvas'),{width:960,height:600})
 const out=target(),g=out.getContext('2d',{alpha:false,willReadFrequently:true}),bg='#f7f7f5',ink='#262841',blue='#505cd5'
 const ease=(t,s,d)=>{const u=Math.min(1,Math.max(0,(t-s)/d));return u*u*(3-2*u)}
 const gesture=tipGestures(g,ease)
 function box(x,y,w,h,r,c,s=0){g.beginPath();g.roundRect(x,y,w,h,r);if(s){g.lineWidth=s;g.strokeStyle=c;g.stroke()}else{g.fillStyle=c;g.fill()}}
 let demo,id
 window.prepare=(name,num)=>{demo=window['demo'+name];id=num}
 window.body=t=>{
  g.reset();g.fillStyle=bg;g.fillRect(0,0,960,600);g.save();demo(g,id,t,gesture);g.restore()
 }
 let plate,point,draw
 const clamp=(v,a,b)=>Math.max(a,Math.min(v,b))
 window.slide=async({src,m,rect,label,seq,paper,art})=>{
  const photo=new Image();photo.src=src;await photo.decode()
  g.reset();g.fillStyle=bg;g.fillRect(0,0,960,600)
  const W=m?390:1400,H=m?830:930,k=m?.66:.62,ox=m?37:46,oy=(600-H*k)/2
  const [x,y,w,h]=rect,X=x+w/2,Y=y+h/2
  const px=ox+X*k,py=oy+Y*k
  g.save();g.beginPath();g.roundRect(ox,oy,W*k,H*k,m?15:5);g.clip()
  g.drawImage(photo,ox,oy,W*k,H*k)
  if(paper&&art){
   const tile=new Image();tile.src=art;await tile.decode()
   const [l,top,r,bottom]=paper
   let width=Math.min((r-l)*(m?.98:.77),(bottom-top)*1.58)*k
   g.drawImage(tile,ox+(l+r)*k/2-width/2+(m?0:(px<480?1:-1)*width*.12),oy+(top+bottom)*k/2-width/3.2,width,width/1.6)
  }
  g.restore();box(ox,oy,W*k,H*k,m?15:5,'#d0d1d6',1.3)
  draw=seq.at(-1)==='@draw'
  if(draw){point=[ox+x*k,py,w*k];plate=target();plate.getContext('2d').drawImage(out,0,0);return}
  const cw=Math.min(Math.max(135,w+38,m?222:134),W),ch=Math.min(195,Math.max(102,h+46))
  const cx=clamp(X-cw/2,0,W-cw),cy=clamp(Y-ch/2,0,H-ch)
  const z=Math.min(m?2.65:1.96,(m?552:455)/cw,280/ch),dw=cw*z,dh=ch*z
  const dx=m?630-dw/2:(px<480?Math.min(920-dw,Math.max(px+w*k/2+41,99)):Math.max(48,Math.min(px-w*k/2-dw-55,844-dw)))
  const dy=m?317-dh/2:clamp(py-dh/2,95,570-dh)
  const tx=dx+(X-cx)*z,ty=dy+(Y-cy)*z
  g.lineWidth=2;g.strokeStyle=blue
  const a=px<dx?1:-1,start=px+a*(w*k/2+4),end=a>0?dx:dx+dw
  g.beginPath();g.moveTo(start,py);g.bezierCurveTo((start+end)/2,py,(start+end)/2,ty,end,ty);g.stroke()
  box(px-w*k/2-4,py-h*k/2-4,w*k+8,h*k+8,5,blue,2.5)
  g.save();g.shadowColor='#25233630';g.shadowBlur=12;g.shadowOffsetY=3;box(dx,dy,dw,dh,11,'white');g.restore()
  g.save();g.beginPath();g.roundRect(dx,dy,dw,dh,11);g.clip()
  g.drawImage(photo,cx*photo.width/W,cy*photo.height/H,cw*photo.width/W,ch*photo.height/H,dx,dy,dw,dh)
  box(tx-w*z/2+2,ty-h*z/2+2,w*z-4,h*z-4,7,blue,3);g.restore()
  box(dx,dy,dw,dh,11,'#cdced5',1.5)
  if(label){
   g.font='bold '+(m?36:28)+'px "Noto Sans CJK JP"';g.textAlign='center';g.textBaseline='middle'
   let lw=Math.min(g.measureText(label).width+34, m?600:490)
   const center=clamp(dx+dw/2,lw/2+10,950-lw/2)
   if(!m)box(center-lw/2,dy-63,lw,49,10,ink)
   g.fillStyle=m?ink:'#fff';g.fillText(label,center,dy-(m?55:40),lw-32)
  }
  point=[tx+Math.min(w*z*.16,32),ty+Math.min(10,h*z*.12)]
  plate=target();plate.getContext('2d').drawImage(out,0,0)
 }
 window.intro=t=>{
  g.drawImage(plate,0,0)
  const [x,y,w]=point
  if(draw){
   const at=u=>[x+w*u,y-8+16*u]
   g.beginPath();g.moveTo(...at(0));g.lineTo(...at(ease(t,.24,.7)));g.lineWidth=5;g.lineCap='round';g.strokeStyle=ink;g.stroke()
   gesture(t,[[.24,.94,at]])
  }else gesture(t,[[.74,.9,point]])
 }
 window.pack=(which,start,count,format='image/jpeg')=>Array.from({length:count},(_,i)=>{
  window[which]((start+i)/30);return out.toDataURL(format,.965).split(',')[1]
 })
})()
