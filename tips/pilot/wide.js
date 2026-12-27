// The wide workspace uses the real left rail and right inspector. Controls
// are measured by Playwright in editor pixels, including the layer picker.
(async ({files,frames})=>{
  const images={};
  for(const [key,src] of Object.entries(files)){
    const img=new Image();
    img.src=src;await img.decode();images[key]=img;
  }
  const canvas=document.createElement('canvas');
  canvas.width=960;canvas.height=600;
  const g=canvas.getContext('2d');
  const ease=(t,start,duration)=>{
    const u=Math.max(0,Math.min(1,(t-start)/duration));
    return u*u*(3-2*u);
  };
  const gestures=tipGestures(g,ease);
  const accent='#515bd9';
  const scale=.62,ox=(960-1400*scale)/2,oy=(600-930*scale)/2;
  const view=(x,y)=>[ox+x*scale,oy+y*scale];
  const center=([x,y,w,h])=>[x+w/2,y+h/2];
  const paper=(key,x,y)=>{
    const [a,b,w,h]=frames[key].paper;
    return view(a+w*x/600,b+h*y/600);
  };
  const rail=(key,button,label)=>({key,button,label,n:42,rail:true});
  const menu=(key,button,crop,n=35)=>({key,button,crop,n});
  const pick=(name,x,y)=>[
    rail('pick'+name,'tool','絵から層を選ぶ'),
    {key:'point'+name,point:[x,y],n:38},
    menu('choose'+name,'row',[1110,179,278,name==='Leaf'?231:187],30),
    menu('confirm'+name,'choose',[1110,179,278,name==='Leaf'?231:187],31),
  ];
  const filters=[
    rail('start','fx','効果'),
    menu('effects','section',[1107,54,259,132]),
    menu('filters','types',[1111,96,232,112]),
  ];
  const plans={
    2:[...pick('Leaf',296,108),...pick('Face',345,245),{key:'done',n:39}],
    3:[{key:'scarf',n:54,draw:'line'},
       menu('stroke','tool',[964,875,111,51],43)],
    6:[rail('start','fill','塗り'),
       {...menu('fill','mode',[59,873,218,56],38),observe:true}],
    59:[rail('shapes','tool','レイヤー'),
        menu('layer','add',[1102,764,185,52]),
        {key:'upper',n:47,draw:'band'},
        menu('upper','mode',[1105,56,211,124]),
        menu('modes','multiply',[1119,196,187,144]),
        menu('apply','apply',[1199,727,193,83])],
    110:[...filters,
        menu('types','gauss',[1115,244,216,148]),
        menu('gauss','more',[749,205,254,109]),
        menu('outline','outline',[753,440,227,165]),
        menu('order','down',[750,211,264,95],41),
        {key:'swapped',n:27,crop:[750,211,264,95]}],
    123:[...filters,menu('types','lens',[1116,449,217,166],40)],
  };
  function place(step){
    const {key,button,rail}=step;
    if(!step.crop&&!button)return;
    const rect=button&&frames[key][button];
    const [x,y,w,h]=step.crop||[0,center(rect)[1]-69,58,138];
    const [a,b]=view(x+w/2,y+h/2);
    const zoom=rail?2.32:Math.min(2.65,467/w,326/h);
    const W=w*zoom,H=h*zoom;
    const limit=(value,min,max)=>Math.min(max,Math.max(min,value));
    const X=rail?121:limit(a-W/2,62,898-W);
    const Y=rail?limit(b-H/2,76,561-H):limit(b>313?oy+y*scale-H-49:oy+(y+h)*scale+49,18,582-H);
    const coord=(u,v)=>[X+(u-x)*zoom,Y+(v-y)*zoom];
    step.zoom={x,y,w,h,X,Y,W,H,zoom,coord,rect};
    if(!step.observe&&rect){
      const [u,v]=center(rect);
      const offset=button==='row'?rect[0]+54:button==='section'?rect[0]+147:
        button==='mode'?rect[0]+34:button==='down'?u+1:u+6;
      step.target=coord(offset,v+4);
    }
  }
  function plan(list){
    let count=0;
    const actions=[];
    for(const part of list){
      const start=count;
      part.start=start;count+=part.n;part.end=count;
      place(part);
      if(part.point)part.target=paper(part.key,...part.point);
      if(part.target)actions.push([count-11,count-4,part.target]);
      if(part.draw==='line')part.path=u=>paper(part.key,151+256*u,354+118*u*(1-u));
      if(part.draw==='band')part.path=u=>paper(part.key,105+390*u,400-218*u);
      if(part.draw)actions.push([start+10,count-9,part.path]);
    }
    return {list,count,actions:actions.map(([a,b,p])=>[a/30,b/30,p])};
  }
  const plansById={};
  function box(x,y,w,h,r){
    g.beginPath();g.roundRect(x,y,w,h,r);
  }
  function mark(x,y,w,h,width=3){
    box(x,y,w,h,6);
    g.strokeStyle='#fff';g.lineWidth=width+3;g.stroke();
    g.strokeStyle=accent;g.lineWidth=width;g.stroke();
  }
  function magnify(step){
    const {key,rail,label}=step;
    const {x,y,w,h,X,Y,W,H,zoom,coord,rect}=step.zoom;
    const [u,v]=view(x,y),[a,b]=view(x+w/2,y+h/2);
    const sx=rail?u+w*scale:a,sy=rail?b:Y>v?v+h*scale:v;
    const tx=rail?X:X+W/2,ty=rail?b:Y>v?Y:Y+H;
    g.beginPath();g.moveTo(sx,sy);g.lineTo(tx,ty);
    g.lineWidth=5;g.strokeStyle='white';g.stroke();
    g.lineWidth=2.5;g.strokeStyle=accent;g.stroke();
    mark(u,v,w*scale,h*scale);
    g.save();
    box(X,Y,W,H,9);
    g.shadowColor='#15183230';g.shadowBlur=16;g.shadowOffsetY=3;
    g.fillStyle='#fff';g.fill();
    g.shadowColor='transparent';g.clip();
    g.drawImage(images[key],x*2,y*2,w*2,h*2,X,Y,W,H);
    g.restore();
    g.lineWidth=2;g.strokeStyle='#c9cad4';g.stroke();
    if(rail||step.observe){
      mark(...coord(rect[0]+1,rect[1]+1),(rect[2]-2)*zoom,(rect[3]-2)*zoom,4);
    }
    if(label){
      g.font='700 28px "Noto Sans CJK JP", sans-serif';
      const width=g.measureText(label).width+30;
      const L=X+W/2-width/2;
      box(L,Y-60,width,47,9);
      g.fillStyle='#282943';g.fill();
      g.fillStyle='#fff';g.textAlign='center';g.textBaseline='middle';
      g.fillText(label,X+W/2,Y-36);
    }
  }
  function drawScreen(id,part,n){
    const {key,start,draw}=part;
    g.fillStyle='#f7f6f3';g.fillRect(0,0,960,600);
    g.save();
    box(ox,oy,1400*scale,930*scale,8);g.clip();
    g.translate(ox,oy);g.scale(scale,scale);
    g.drawImage(images[key],0,0,1400,930);
    // Imported demonstration layers don't use the user's persistence layer.
    // Use the clean document header in place of capture-session notices.
    if(key!=='start')g.drawImage(images.start,0,0,480,110,0,0,240,55);
    if(['stroke','shapes','layer','upper','modes','apply'].includes(key))
      g.drawImage(images.start,746,0,1130,110,373,0,565,55);
    const [x,y,w,h]=frames[key].paper;
    const u=ease(n,start+10,part.n-19);
    if(id===6)g.drawImage(images.blank,x,y,w,h);
    if(id===3&&draw==='line'){
      g.save();
      g.beginPath();g.rect(x,y,w*(155+256*u)/600,h);g.clip();
      g.drawImage(images.stroke,x*2,y*2,w*2,h*2,x,y,w,h);
      g.restore();
    }
    if(id===59&&(draw==='band'||['upper','modes','apply'].includes(key))){
      g.save();g.beginPath();g.rect(x,y,w*(draw==='band'?(105+390*u)/600:1),h);g.clip();
      g.drawImage(images.art59,6,105,308,370,x+w/6,y+h/10,w*2/3,h*.8);
      g.restore();
    }
    if(id===110||id===123){
      const split=['gauss','outline','order','swapped'].includes(key);
      g.save();g.beginPath();g.rect(x,y,split?739-x:w,h);g.clip();
      if(id===123)g.drawImage(images.art123,87,0,600,600,x,y,w,h);
      else g.drawImage(images[split?'art110':'star'],key==='swapped'?520:40,92,400,400,x,y,w,h);
      g.restore();
    }
    g.restore();
    if(part.zoom)magnify(part);
  }
  window.entryFrame=([id,n,format])=>{
    const {list,count,actions}=plansById[id]??=plan(plans[id]);
    if(n<0)return count;
    const step=list.find(s=>s.end>n);
    drawScreen(id,step,n);
    if(step.target||step.draw){
      gestures(Math.max(n/30,actions[0][0]-.13),actions,.29);
    }
    return canvas.toDataURL(format,.94).split(',')[1];
  };
})
