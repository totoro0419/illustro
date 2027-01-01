// Read only the visible chrome's geometry and Illustro's own vector icons.
// Never read a canvas, thumbnail, work name, custom brush or form value.
import {icon} from '../icons';

const ink='#25273d', focus='#505cd5', white='#fff';
const clamp=(value,a,b)=>Math.max(a,Math.min(b,value));
export function surface(){
  const c=document.createElement('canvas');
  c.width=960;c.height=600;
  return c;
}
export function box(g,x,y,w,h,r,c,line=0){
  g.beginPath();g.roundRect(x,y,w,h,r);
  if(line){g.strokeStyle=c;g.lineWidth=line;g.stroke()}
  else{g.fillStyle=c;g.fill()}
}
function text(g,s,x,y,n,w,color=ink){
  g.fillStyle=color;g.font='600 '+n+'px system-ui, sans-serif';
  g.textAlign='center';g.textBaseline='middle';g.fillText(s,x,y,w);
}
const images=new Map();
function glyph(node,id){
  const shared={studioLayerTarget:'layers',studioBrush:'presets',handTools:'brush'};
  const svg=shared[id]?icon(shared[id]):node.querySelector('svg.ui-icon')?.outerHTML;
  if(!svg)return;
  if(!images.has(svg)){
    const img=new Image();
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg.replaceAll('currentColor',ink).replace('width="24" height="24"','width="80" height="80"'));
    images.set(svg,img.decode().then(()=>img).catch(()=>undefined));
  }
  return images.get(svg);
}
function bounds(node){
  if(!node)return;
  const {x,y,width:w,height:h}=node.getBoundingClientRect();
  return w&&h?{x,y,w,h}:undefined;
}
const selectors=['.topbar button','#toolShelf button','#handBar button','#studioBrush','#studioLayerTarget',
  '#studioColor','#workspaceDocument','#workspaceHistory','#workspaceReference','#studioStroke','#undo','#redo'];
const labels={fileActionsOpen:'作品',save:'保存',studioSettings:'設定',studioBrush:'ブラシ',studioLayerTarget:'Layer 1',viewActionsOpen:'100%'};
// Measure an inert set of empty slots using the same CSS grid as the
// compact tool picker. No duplicate ids or editor event handlers.
async function toolGrid(key){
  const tools=[...document.querySelectorAll('#toolShelf button')].filter(b=>!b.closest('[hidden]')&&getComputedStyle(b).display!=='none');
  const node=document.createElement('nav');
  node.className='tip-tool-measure';node.inert=true;node.style.visibility='hidden';
  const cells=tools.map(b=>{
    const cell=document.createElement('button');
    cell.type='button';cell.style.order=getComputedStyle(b).order;
    node.append(cell);
    return {id:b.id,label:b.querySelector('.tool-caption')?.textContent||b.title,cell,ready:glyph(b,b.id)};
  });
  let area,target;
  document.body.append(node);
  try{
    area=bounds(node);
    for(const item of cells)Object.assign(item,bounds(item.cell));
    target=cells.find(item=>'#'+item.id===key);
  }finally{node.remove()}
  if(!area||!target?.w)return;
  const offset=target.y-clamp(target.y,area.y,area.y+area.h-target.h);
  await Promise.all(cells.map(async item=>{item.y-=offset;item.img=await item.ready}));
  return {...target,grid:true,cover:area,paint(g){
    g.save();box(g,area.x,area.y,area.w,area.h,0,white);g.clip();
    for(const {x,y,w,h,img,label} of cells){
      if(img)g.drawImage(img,x+14,y+h/2-11,22,22);
      g.fillStyle=ink;g.font='500 12px system-ui, sans-serif';g.textAlign='left';g.textBaseline='middle';
      g.fillText(label,x+46,y+h/2,w-50);
    }
    g.restore();
  }};
}
export async function measure(mode,first){
  const W=innerWidth,H=innerHeight;
  if(first.startsWith('#ih')){
    // Creation and recovery start in Home. Do not place these over a canvas.
    const nav=[...document.querySelectorAll('.ih-nav-item')].map(el=>({
      ...bounds(el),id:el.id,label:el.textContent
    })).filter(b=>b.w&&b.y>=0);
    const header=bounds(document.querySelector('.ih-header'));
    const height=header?.h||60;
    return {W,H,mode,paper:{x:.48*W,y:height,w:.5*W,h:H-height},find:key=>nav.find(b=>'#'+b.id===key),paint(g){
      box(g,0,0,W,H,0,'#f6f6f8');
      box(g,0,0,W,height,0,white);
      box(g,0,height,W,1,0,'#dadade');
      for(const {x,y,w,h,label} of nav)text(g,label,x+w/2,y+h/2,14,w-6);
    }};
  }
  const bar=bounds(document.getElementById('handBar'));
  const rail=bounds(document.getElementById('toolShelf'));
  const paper=bounds(document.getElementById('canvasArea'))||{x:0,y:0,w:W,h:H};
  const top=bounds(document.querySelector('#app .topbar'));
  const buttons=[];
  const sliders=[...document.querySelectorAll('#app .drawing-controls .workspace-range')].map(bounds).filter(Boolean);
  const nodes=document.querySelectorAll(selectors.map(x=>'#app '+x).join(','));
  const rows=[];
  for(const el of nodes){
    const id=el.id||el.dataset.link, r=bounds(el);
    if(!r||!id||r.x>=W||r.x+r.w<0)continue;
    const shelf=el.closest('#toolShelf')!==null;
    const item={...r,id,shelf,hand:!!el.closest('#handBar')};
    buttons.push(item);
    if(shelf)rows.push(item);
    item.ready=glyph(el,id);
  }
  // Short tablet screens use a scrolling tool rail. Bring the target
  // into view on the model only, without scrolling the editor itself.
  const active=rows.find(b=>'#'+b.id===first);
  if(rail&&active){
    const offset=active.y-clamp(active.y,rail.y+4,rail.y+rail.h-active.h-4);
    for(const b of rows)b.y-=offset;
  }
  await Promise.all(buttons.map(async b=>{b.img=await b.ready}));
  const visible=buttons.filter(b=>b.y+b.h/2>0&&b.y+b.h/2<H&&
    (!b.shelf||!rail||b.y+b.h/2>rail.y&&b.y+b.h/2<rail.y+rail.h));
  function paint(g){
    box(g,0,0,W,H,0,'#fafafa');
    box(g,paper.x,paper.y,paper.w,paper.h,0,'#e4e4e7');
    for(const area of [rail,top,bar]){
      if(!area)continue;
      box(g,area.x,area.y,area.w,area.h,0,white);
      box(g,area.x,area.y,area.w,area.h,0,'#dedee3',1);
    }
    for(const {x,y,w,h} of sliders){
      box(g,x+4,y+h*.7,w-8,3,1,'#c8c8cf');
      box(g,x+w*.34,y+h*.7-5,12,12,6,'#636571');
    }
    for(const {id,img,x,y,w,h} of visible){
      const word=labels[id], cx=x+w/2,cy=y+h/2;
      if(id==='studioColor'||id==='handSwapColor'){
        box(g,cx-12,cy-12,24,24,12,id==='studioColor'?ink:'#bbbcc7');
      }else if(id==='viewActionsOpen')text(g,'100%',cx,cy,12,w-4);
      else{
        const show=word&&w>=63, size=Math.min(23,h-4,w-2);
        if(img)g.drawImage(img,(show?x+5:cx-size/2),cy-size/2,size,size);
        if(show)text(g,word,cx+13,cy,12,w-32);
      }
      if(id==='paint'||id==='handTools')box(g,cx-12,y+h-2,24,2,1,focus);
    }
  }
  return {W,H,mode,paper,paint,find:key=>visible.find(b=>'#'+b.id===key)};
}

// Panel controls only exist after an interaction. Use small, isolated samples
// built from the same UI in a disposable editor. Position by the panel's
// edge or center, never by a recorded cursor position.
function sample(step,model,atlas){
  const [,,page,sx,sy,sw,sh,W,H,x,y,w,h,cx,cy,cw,ch]=step;
  const k=Math.min(1,model.W/W,model.H/H);
  const anchor=(p,len,span,dest)=>p*2+len>span*1.4?dest-(span-p)*k:
    p*2+len<span*.6?p*k:dest/2+(p-span/2)*k;
  const l=clamp(anchor(cx,cw,W,model.W),0,model.W-cw*k);
  const t=clamp(anchor(cy,ch,H,model.H),0,model.H-ch*k);
  return {x:l+(x-cx)*k,y:t+(y-cy)*k,w:w*k,h:h*k,cover:{x:l,y:t,w:cw*k,h:ch*k},
    paint(g){
      g.save();
      g.shadowColor='#21223a24';g.shadowBlur=8;
      box(g,l,t,cw*k,ch*k,5,white);g.restore();
      g.drawImage(atlas.get(page),sx,sy,sw,sh,l,t,cw*k,ch*k);
    }};
}

// A subject always keeps its own aspect ratio. Find the largest unobstructed
// area of the miniature canvas when a menu or tool grid covers part of it.
function paperFrame(area,art,cover){
  const {x,y,w,h}=area;
  let regions=[area];
  if(cover&&cover.x<x+w&&cover.y<y+h&&cover.x+cover.w>x&&cover.y+cover.h>y){
    const right=cover.x+cover.w,bottom=cover.y+cover.h;
    regions=[
      {x,y,w,h:cover.y-y},{x,y,w:cover.x-x,h},
      {x:right,y,w:x+w-right,h},{x,y:bottom,w,h:y+h-bottom}
    ];
  }
  const fit=r=>Math.min(r.w/art.width,r.h/art.height);
  const room=regions.reduce((a,b)=>fit(a)>=fit(b)?a:b);
  if(fit(room)<=0)return null;
  const scale=.91*fit(room);
  const width=art.width*scale,height=art.height*scale;
  return {x:room.x+(room.w-width)/2,y:room.y+(room.h-height)/2,w:width,h:height};
}

function drawPaper(g,art,r,stroke,u=1){
  if(!r)return;
  const {x,y,w,h}=r;
  g.save();
  g.beginPath();g.rect(x,y,w,h);g.clip();
  g.fillStyle=white;g.fillRect(x,y,w,h);
  g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';
  if(stroke==='reveal'&&u<1){
    if(u<=0){g.restore();return}
    // The path advances monotonically in x. Reveal the completed portion
    // plus a rounded tip following the real tangent and varying width.
    const from=Math.max(0,u-.18);
    g.beginPath();g.rect(x,y,w*art.trace(from)[0],h);
    for(let i=0;i<=40;i++){
      const v=from+(u-from)*i/40,[a,b]=art.trace(v);
      const radius=art.radius(v)*w+1;
      g.moveTo(x+a*w+radius,y+b*h);g.arc(x+a*w,y+b*h,radius,0,Math.PI*2);
    }
    g.clip();
  }
  g.drawImage(art,x,y,w,h);
  if(stroke==='scarf'&&u>0){
    g.lineWidth=w*17/600;g.lineCap=g.lineJoin='round';g.strokeStyle=white;
    g.beginPath();
    for(let i=0;i<=32;i++){
      const [a,b]=art.trace(u*i/32);g.lineTo(x+w*a,y+h*b);
    }
    g.stroke();
  }
  g.restore();
}

export async function introduction(model,steps,art,id){
  const {W,H,mode,paper}=model;
  const pages=new Map();
  const targets=steps.map(([key],i)=>i===0?model.find(key):undefined);
  if(steps[0][0]==='#handTools'&&steps.length>1)targets[1]=await toolGrid(steps[1][0]);
  await Promise.all(steps.map(async ([key,,page],i)=>{
    if(targets[i]||key.startsWith('@')||pages.has(page))return;
    const img=new Image();pages.set(page,img);
    img.src=new URL(`./plates/controls/${mode}${page}.webp`,import.meta.url).href;
    await img.decode();
  }));
  // A single paper and a separate magnifier. Even at an extreme aspect
  // ratio the magnifier cannot cover or become part of the artwork.
  const portrait=H>W;
  const room=portrait?394:546;
  const k=Math.min((room-22)/W,554/H);
  const ox=14+(room-W*k)/2,oy=(600-H*k)/2;
  const lensX=room+36,lensW=940-lensX;
  const stroke=steps[0][0]==='@draw'?(id===3?'scarf':'reveal'):null;
  if(stroke&&typeof art.trace!=='function')throw Error('Missing pen path '+id);
  const controls=steps.map((step,i)=>step[0]==='@draw'?null:targets[i]||sample(step,model,pages));
  const overlaps=(a,b)=>a&&b&&a.x<b.x+b.w&&a.y<b.y+b.h&&a.x+a.w>b.x&&a.y+a.h>b.y;
  const frames=controls.map(control=>paperFrame(paper,art,control?.cover));
  // Prefer the same paper placement throughout an explanation, including
  // when a bottom sheet opens and closes. Some full-screen menus occlude it.
  const fixed=frames.filter(r=>r&&!controls.some(c=>overlaps(r,c?.cover)))
    .sort((a,b)=>b.w-a.w)[0];
  const plate=surface(),g=plate.getContext('2d',{alpha:false});
  let index=-1,point;
  function compose(i){
    const [,label]=steps[i],target=controls[i];
    const r=fixed||frames[i];
    const {x,y,w,h}=target;
    const X=x+w/2,Y=y+h/2,px=ox+X*k,py=oy+Y*k;
    const vertical=target.shelf||target.hand&&mode==='side';
    const cw=Math.min(W,vertical?w+16:target.hand?3*w:Math.max(w+30,portrait?166:118));
    const ch=Math.min(H,vertical?3*h:target.hand||target.grid?h+10:Math.max(h+42,100));
    const cx=clamp(X-cw/2,0,W-cw),cy=clamp(Y-ch/2,0,H-ch);
    const z=Math.min(3.65,(lensW-6)/cw,(vertical?350:266)/ch);
    const dw=cw*z,dh=ch*z,dx=lensX+(lensW-dw)/2,dy=323-dh/2;
    const tx=dx+(X-cx)*z,ty=dy+(Y-cy)*z;
    box(g,0,0,960,600,0,'#f7f7f5');
    // Route the guide behind the paper. A line across the picture can
    // otherwise look like a new stroke, especially in the line art lessons.
    const start=px+w*k/2+4,edge=ox+W*k;
    g.save();g.strokeStyle=focus;g.lineWidth=2;g.beginPath();
    g.moveTo(edge,py);g.bezierCurveTo((edge+dx)/2,py,(edge+dx)/2,ty,dx,ty);g.stroke();
    g.beginPath();g.roundRect(ox,oy,W*k,H*k,portrait?12:6);g.clip();
    g.save();g.translate(ox,oy);g.scale(k,k);
    model.paint(g);
    target.paint?.(g);
    g.restore();
    g.beginPath();g.moveTo(start,py);g.lineTo(edge,py);g.stroke();
    if(r)drawPaper(g,art,{x:ox+k*r.x,y:oy+k*r.y,w:r.w*k,h:r.h*k},stroke);
    g.restore();
    box(g,ox,oy,W*k,H*k,portrait?12:6,'#c8c9d2',1.6);
    box(g,px-w*k/2-4,py-h*k/2-4,w*k+8,h*k+8,5,focus,3);
    g.save();box(g,dx,dy,dw,dh,10,white);g.clip();
    g.translate(dx-cx*z,dy-cy*z);g.scale(z,z);
    if(target.paint)target.paint(g);else model.paint(g);
    g.restore();
    box(g,dx,dy,dw,dh,10,'#c8c9d2',1.6);
    box(g,tx-w*z/2+1,ty-h*z/2+1,w*z-2,h*z-2,6,focus,3);
    if(label)text(g,label,lensX+lensW/2,dy-46,portrait?35:32,lensW-5);
    point=[tx+Math.min(w*z*.14,28),ty+Math.min(8,h*z*.1)];
  }
  const closeup=paperFrame({x:35,y:0,w:890,h:600},art);
  const animate=(out,i,t,gesture,ease)=>{
    if(steps[i][0]==='@draw'){
      const at=u=>{
        const [a,b]=art.trace(u);
        return [closeup.x+closeup.w*a,closeup.y+closeup.h*b];
      };
      box(out,0,0,960,600,0,'#f7f7f5');
      drawPaper(out,art,closeup,stroke,ease(t,.24,.7));
      gesture(t,[[.24,.94,at]]);
      return;
    }
    if(i!==index){compose(i);index=i}
    out.drawImage(plate,0,0);
    gesture(t,[[.72,.9,point]]);
  };
  animate.source=i=>targets[i]?'editor':steps[i][0].startsWith('@')?'gesture':'panel';
  return animate;
}
