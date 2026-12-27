// One view of the drawing screen and a magnified view of the same controls.
// All coordinates are measured in the 390 x 830 phone layout.
(async files=>{
  const images={};
  for(const [name,src] of Object.entries(files)){
    const image=new Image();
    image.src=src;
    await image.decode();
    images[name]=image;
  }
  const canvas=document.createElement('canvas');
  canvas.width=960;canvas.height=600;
  const g=canvas.getContext('2d'),accent='#515bd9';
  const ease=(t,s,d)=>{
    const u=Math.min(1,Math.max(0,(t-s)/d));
    return u*u*(3-2*u);
  };
  const gestures=tipGestures(g,ease);
  // Capture, crop, click target, duration (frames), optional icon name.
  // A null target means observe the result; never press an active setting.
  const shelf=['start',[53,761,238,67],[180,800],39,'道具一覧'];
  const effects=[
    shelf,
    ['tools',[195,606,185,148],[248,691],32],
    ['effects',[9,264,250,142],[159,342],38],
    ['filters',[45,355,246,71],[202,398],35],
  ];
  const steps={
    2:[
      ['start',[173,0,217,56],[361,34],35,'設定'],
      ['settings',[15,417,204,105],[132,495],38],
      ['finger',[19,467,192,85],[46,535],33],
      ['off',[19,467,192,85],null,19],
      ['off',[172,279,218,60],[361,309],27],
    ],
    3:[
      ['start',[12,201,366,366],null,55,'','line'],
      ['stroke',[177,714,213,51],[357,749],43,'この一筆'],
    ],
    6:[
      shelf,
      ['tools',[195,464,183,143],[249,541],34],
      ['fill',[2,713,193,109],null,34,'','auto'],
    ],
    59:[
      ['start',[143,761,247,68],[361,799],38,'レイヤー'],
      ['layer',[4,711,235,52],[45,744],33,'追加'],
      ['upper',[7,426,220,120],null,28],
      ['start',[12,201,366,366],null,42,'','band'],
      ['start',[143,761,247,68],[361,799],29,'レイヤー'],
      ['upper',[0,281,204,105],[111,365],35],
      ['blend',[14,466,199,139],[125,541],34],
      ['apply',[178,702,206,61],[307,734],31],
    ],
    110:[
      ...effects,
      ['types',[12,319,212,154],[169,394],35],
      ['gauss',[0,252,200,106],[34,297],30],
      ['again',[12,425,235,100],[153,506],33],
      ['outline',[13,431,219,161],[143,516],34],
      ['order',[10,421,245,110],[181,458],40,'順番'],
    ],
    123:[...effects,['types',[12,532,225,159],[172,617],38]],
  };
  const mx=42,my=26,scale=548/830,cx=635;
  const phone=document.createElement('canvas');
  phone.width=780;phone.height=1660;
  const ui=phone.getContext('2d');
  ui.scale(2,2);
  const base=(key,source)=>ui.drawImage(images[key],...source,12,201,366,366);
  function surface(id,scene,t){
    const {key,action,start}=scene;
    ui.drawImage(images[key],0,0,390,830);
    // Keep the recording session's status outside the demonstration.
    if(key!=='start')ui.drawImage(images.start,0,0,780,110,0,0,390,55);
    const bottom=({tools:324,settings:280,finger:280,off:280,layer:280,
      upper:280,blend:280,apply:280,effects:225,filters:225,types:225,
      gauss:225,again:225,outline:225,order:225})[key]??567;
    ui.save();
    ui.beginPath();ui.rect(12,201,366,bottom-201);ui.clip();
    if(id===2)ui.drawImage(poster,12,201,366,366);
    if(id===3){
      ui.drawImage(images.before,12,201,366,366);
      const w=action==='line'?(155+256*ease(t,.39,1.05))*.61:366;
      ui.beginPath();ui.rect(12,201,w,366);ui.clip();
      ui.drawImage(images.white,12,201,366,366);
    }
    if(id===6)ui.drawImage(images.blank,12,201,366,366);
    if(id===59){
      const after=scene.start>clips[59].scenes.find(part=>part.action==='band').start;
      const shape=key=>ui.drawImage(images[key],6,105,308,370,54,214,282,339);
      ui.fillStyle='#faf8f3';ui.fillRect(12,201,366,366);
      shape(after?'art59':'base59');
      if(action==='band'){
        const mix=ease(t,start/30+.2,.93);
        ui.beginPath();ui.rect(54,214,282*mix,339);ui.clip();
        shape('art59');
      }
    }
    if(id===110)base('art110',[40,92,400,400]);
    if(id===123)base('art123',[87,0,600,600]);
    ui.restore();
  }
  const round=(x,y,w,h,r)=>{
    g.beginPath();g.roundRect(x,y,w,h,r);
  };
  function mark(x,y,w,h){
    round(x,y,w,h,7);
    g.lineWidth=7;g.strokeStyle='#ffffffdd';g.stroke();
    g.lineWidth=4;g.strokeStyle=accent;g.stroke();
  }
  function shot([key,[x,y,w,h],at,frames,label,action],start){
    const zoom=Math.min(560/w,(action==='line'||action==='band'?455:368)/h);
    const left=cx-w*zoom/2,top=(label?298:268)-h*zoom/2;
    const coord=([a,b])=>[left+(a-x)*zoom,top+(b-y)*zoom];
    return {key,x,y,w,h,frames,start,label,action,coord,zoom,left,top,target:at&&coord(at)};
  }
  const clips={};
  for(const [id,list] of Object.entries(steps)){
    let n=0;
    const actions=[];
    const scenes=list.map(step=>{
      const part=shot(step,n);
      const {target,action,coord}=part;
      const s=n/30;
      n+=part.frames;
      if(target)actions.push([n/30-.34,n/30-.11,target]);
      if(action==='line')actions.push([s+.39,s+1.44,u=>coord([12+.61*(151+256*u),201+.61*(354+118*u*(1-u))])]);
      if(action==='band')actions.push([s+.2,s+1.13,u=>coord([55+280*u,453-157*u])]);
      return part;
    });
    clips[id]={scenes,actions,count:n};
  }
  window.entryFrame=([id,n,format])=>{
    const {scenes,actions,count}=clips[id];
    if(n<0)return count;
    const scene=scenes.find(part=>n<part.start+part.frames);
    const {key,x,y,w,h,left,top,zoom,label,action,coord}=scene;
    const t=n/30;
    surface(id,scene,t);
    g.fillStyle='#f7f6f3';g.fillRect(0,0,960,600);
    g.save();
    round(mx,my,390*scale,830*scale,15);g.clip();
    g.drawImage(phone,mx,my,390*scale,830*scale);g.restore();
    g.strokeStyle='#cbccd3';g.lineWidth=2;g.stroke();
    const a=mx+x*scale,b=my+y*scale,c=w*scale,d=h*scale;
    // The connector leads from the original location to the enlarged region.
    g.beginPath();g.moveTo(a+c,b+d/2);
    g.bezierCurveTo(331,b+d/2,321,top+h*zoom/2,left,top+h*zoom/2);
    g.strokeStyle='#898bca';g.lineWidth=2.5;g.stroke();
    mark(a,b,c,d);
    if(label){
      g.fillStyle='#26283e';g.font='700 38px "Noto Sans CJK JP", sans-serif';
      g.textAlign='center';g.textBaseline='middle';g.fillText(label,cx,top-54);
    }
    g.save();
    round(left,top,w*zoom,h*zoom,10);g.clip();
    g.drawImage(phone,2*x,2*y,2*w,2*h,left,top,w*zoom,h*zoom);
    g.restore();
    g.lineWidth=2;g.strokeStyle='#dadbe1';g.stroke();
    if(action==='auto')mark(...coord([14,719]),87*zoom,43*zoom);
    // Give the first icon time to register before pressing it.
    const time=actions[0][0]>.7?Math.max(t,actions[0][0]-.13):t;
    if(scene.target||action==="line"||action==="band")gestures(time,actions,.29);
    return canvas.toDataURL(format,.94).split(',')[1];
  };
})
