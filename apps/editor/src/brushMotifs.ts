import type {Resource} from '@illustro/brush-rt';

// Small self-contained alpha masks. Coordinates use a 64-unit square, y down.
// Never call Math.random: imported and built-in copies must match on every device.
export function motif(id:string, variant=0, width:64|128=64):Resource {
 // Re-evaluate the original geometry, including sub-pixel lines, rather
 // than enlarging a 64px bitmap. Paper patterns keep their own frequency.
 const scale=width/64,alpha=new Array<number>(width*width).fill(0);
 let seed=variant+73;
 for(const c of id)seed=(31*seed+c.charCodeAt(0))>>>0;
 function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
 const {PI,sin,cos,abs,hypot,pow,min,max}=Math;
 function field(f:(x:number,y:number)=>number){
  for(let i=0;i<alpha.length;i++)alpha[i]=max(0,min(1,f((i%width+.5)/scale-32,(Math.floor(i/width)+.5)/scale-32)));
 }
 function ellipse(x:number,y:number,w:number,h=w,a=0,ink=1,soft=0){
  x*=scale;y*=scale;w*=scale;h*=scale;
  const c=cos(a),s=sin(a),dx=abs(w*c)+abs(h*s)+1,dy=abs(w*s)+abs(h*c)+1;
  for(let j=max(0,Math.floor(y-dy));j<min(width,y+dy);j++)for(let i=max(0,Math.floor(x-dx));i<min(width,x+dx);i++){
   const u=i+.5-x,v=j+.5-y,d=hypot((u*c+v*s)/w,(v*c-u*s)/h);
   const cover=soft?pow(max(0,1-d*d),soft):min(1,max(0,(1-d)*min(w,h)+.5));
   const k=j*width+i;
   if(ink<0)alpha[k]=max(0,alpha[k]!+ink*cover);
   else alpha[k]=max(alpha[k]!,ink*cover);
  }
 }
 function line(x:number,y:number,X:number,Y:number,r:number,end=r,ink=1){
  const n=Math.ceil(hypot(X-x,Y-y))||1;
  for(let i=0;i<=n;i++){const t=i/n;ellipse(x+t*(X-x),y+t*(Y-y),r+t*(end-r),undefined,0,ink)}
 }
 function leaf(x:number,y:number,a:number,length:number,h:number){
  for(let i=0;i<=length;i++){
   const t=i/length,r=h*pow(sin(PI*t),.79);
   if(r>.1)ellipse(x+cos(a)*i,y+sin(a)*i,1.4,r,a);
  }
  line(x,y,x+.78*length*cos(a),y+.78*length*sin(a),.48,.2,-.25);
 }
 switch(id){
  case 'parallel':field((x,y)=>abs(x)<5&&abs(abs(y)-20)<4?1:0);break;
  case 'outline':field((x,y)=>abs(x)<6&&abs(abs(y)-26)<5?1:0);break;
  case 'grain':case 'freckle':case 'sand':case 'spray':case 'inkdrop':case 'snow':
   if(id==='inkdrop')ellipse(31,34,10,8,-.4);
   for(let i=0;i<(id==='sand'?410:id==='grain'?180:id==='snow'?14:55);i++){
    const a=rand()*PI*2,d=rand()**.6*29,r=.55+rand()**3*({snow:3.2,inkdrop:3.7,freckle:1.6,spray:2.3,sand:.75,grain:.48}[id]??1);
    ellipse(32+cos(a)*d,32+sin(a)*d,r,r,0,(1-d/40)*(.5+rand()*.5),id==='snow'?1:0)
   }break;
  case 'grass':case 'meadow':case 'reeds':{
   const n=id==='grass'?8:id==='meadow'?17:5;
   for(let i=0;i<n;i++){
    const x=16+32*rand(),bend=(rand()-.5)*30,h=18+rand()*41;
    for(let k=0;k<60;k++){
     const t=k/60;ellipse(x+bend*t*t,60-t*h,(1-t)*(id==='reeds'?1.3:2.9)+.15,1)
    }
    if(id==='meadow'&&i%3===0)ellipse(x+bend,60-h,2,3,-bend/24,.68)
   }break;
  }
  case 'leaf':leaf(10,54,-.84+variant*.08,58,10+variant*2);break;
  case 'canopy':for(let i=0;i<16;i++){const a=rand()*2*PI;leaf(22+20*rand(),22+20*rand(),a,10+rand()*13,3+rand()*4)}break;
  case 'branch':line(15,61,42,9,2,.65);for(let i=0;i<7;i++){const t=i/7;leaf(15+27*t,61-52*t,i%2?-.4:-1.95,20,5)}break;
  case 'pine':line(32,61,32,4,2,.35);for(let i=0;i<26;i++)for(const d of [-1,1]){
   const x=32+d*(3+i*.76+rand()*5),y=4+i*1.78;line(32,y,x,y+8,1.4,.55);
   line((32+x)/2,y+4,x,y+11,.85,.45)
  }break;
  case 'petal':leaf(14,54,-.86,46,12);ellipse(44,18,3,6,.73,-1);break;
  case 'blossom':case 'sakura':{
   const n=id==='sakura'?5:8;
   for(let i=0;i<n;i++){
    const a=i*2*PI/n-.9;
    ellipse(32+16*cos(a),32+16*sin(a),14,n===5?10:5,a);
    if(n===5)ellipse(32+30*cos(a),32+30*sin(a),5,2.2,a,-1);
   }
   ellipse(32,32,7,7,0,-1);ellipse(32,32,4);break;
  }
  case 'cloud':case 'cirrus':case 'smoke':case 'fog':{
   const haze=id!=='cloud';
   for(let i=0;i<55;i++){
    const a=rand()*6.28,d=rand()**.6*20,r=5+rand()*8;
    ellipse(32+d*cos(a),32+d*sin(a),r,r,0,(.5+rand()*.5)*(1-d/28),haze?2:.3)
   }break;
  }
  case 'rock':field((x,y)=>{const r=hypot(x,y);return max(0,1-(r/30)**5)*(.56+.2*sin(Math.floor((x+y)/6)+Math.floor(y/6)*4)+rand()*.25)});break;
  case 'ripple':case 'wave':for(let i=0;i<12;i++){
   const x=rand()*32,y=4+rand()*54,length=10+rand()*20;
   for(let k=0;k<length;k++)ellipse(x+k,y+sin(k/6)*2,1,.36+sin(k/length*PI),0,.8);
  }break;
  case 'splash':for(let i=0;i<19;i++){
   const a=rand()*PI+PI,d=rand()*27;
   ellipse(32+d*cos(a),55+1.8*d*sin(a),rand()*3+1,.8+rand(),a)
  }break;
  case 'halo':case 'bokeh':case 'pearl':case 'orb':field((x,y)=>{
    const r=hypot(x,y)/30;
    if(r>1)return 0;
    if(id==='pearl')return .15+.67*r+.75*Math.exp(-((x+10)**2+(y+12)**2)/24);
    if(id==='bokeh')return .19+.52*Math.exp(-((r-.91)**2)/.002);
    if(id==='orb')return (1-r)**2;
    return .3*(1-r)**2+Math.exp(-r*r*30);
   });break;
  case 'star':case 'glint':case 'sky':case 'ray':field((x,y)=>{
   if(id==='star'){const a=Math.atan2(x,-y);return 14+8*cos(5*a)>hypot(x,y)?1:0}
   const r=hypot(x,y)/32;
   return (id==='ray'?1:Math.exp(-abs(x*y)/16))*max(0,1-r)**1.35;
  });if(id==='sky')for(let i=0;i<16;i++)ellipse(rand()*62,rand()*62,.5+rand());break;
  case 'spark':case 'rain':for(let i=0;i<9;i++){
   const x=rand()*42,y=rand()*34;line(x,y,x+8,y+25,.3,rand()*1.6+.5,.65+rand()*.35)
  }break;
  case 'flame':for(let j=0;j<4;j++){
    for(let i=0;i<50;i++){
     const t=i/50;ellipse(15+j*11+7*sin(t*5+j),54-t*(48-j*4),10-9*t,7,0,1-.49*t,.9)
    }
   }break;
  case 'lace':case 'frill':for(let x=0;x<=64;x++){
   const curve=sin(x*PI/32);
   ellipse(x,12,1.65);ellipse(x,38+curve*12,2);
   if(id==='frill'){if(x%8===0)line(x,12,x,38+curve*12,.8,2,.68)}
   else{
    ellipse(x,25-curve*9,1);
    if(x%8===4)ellipse(x,45+curve*12,2.6)
   }
  }break;
  // A ribbon starts at phase zero. Put the middle of one stitch there.
  case 'stitch':line(0,32,23,32,4.5);line(41,32,64,32,4.5);break;
  case 'zipper':field((x,y)=>abs(abs(y)-20)<3||abs(y)<19&&abs((x+36+(y>0?8:0))%16-8)<5?1:0);break;
  case 'chain':field((x,y)=>{
   const d=(a:number,b:number)=>abs(hypot(a/20,y/b)-1)<.165;
   return d(x,17)||d(32-abs(x),7)&&abs(x)>14?1:0
  });break;
  case 'rope':case 'braid':case 'ribbon':field((x,y)=>{
    const w=id==='rope'?9:id==='braid'?8:6;
    const n=id==='braid'?3:2;
    let value=0;
    for(let j=0;j<n;j++){
     const t=x*PI/32+2*PI*j/n,d=abs(y-19*sin(t))/w;
     if(d<=1)value=max(value,(.75+cos(t)*.24)*(1-d*.6));
    }
    return value
  });break;
  case 'gem':for(let i=0;i<8;i++){
   const a=PI*i/4,x=cos(a),y=sin(a),u=cos(a+PI/4),v=sin(a+PI/4);
   for(const r of [15,29])line(32+x*r,32+y*r,32+u*r,32+v*r,1.5);
   line(32+15*x,32+15*y,32+29*x,32+29*y,1);
   line(32+15*u,32+15*v,32+29*x,32+29*y,.65)
  }break;
  case 'crack':for(let i=0;i<6;i++){
   let x=32,y=32;
   for(let j=0;j<8;j++){
    const a=i*PI/3+(rand()-.5)*1.4,X=x+4*cos(a),Y=y+4*sin(a);line(x,y,X,Y,1.2-j*.1);x=X;y=Y
   }
  }break;
  case 'grit':{
   // Tile the individual grains too, so a large fill has no box seams.
   field(()=>.08+.18*rand());
   for(let i=0;i<580;i++){
    const x=64*rand(),y=64*rand(),a=rand()*PI,r=.3+1.35*rand(),v=r*(.55+.4*rand()),amount=.32+.68*rand();
    for(let u=-64;u<=64;u+=64)for(let w=-64;w<=64;w+=64){
     if(x+u>=-2&&x+u<=66&&y+w>=-2&&y+w<=66)ellipse(x+u,y+w,r,v,a,amount);
    }
   }break;
  }
  case 'dots':case 'weave':case 'linen':case 'cross':case 'rough':case 'wash':
   field((x,y)=>{
    const a=PI*x/4,b=PI*y/4;
    if(id==='dots')return cos(a)+cos(b)>1.05?1:0;
    if(id==='cross')return max(cos(a+b),sin(a-b))>.72?1:.06;
    if(id==='weave')return .42+.32*sin(a)*cos(b)+.21*cos(a*2);
    if(id==='linen')return .59+.17*sin(2*a)+.18*cos(4*b)+.11*rand();
    return .25+.58*rand()+.21*cos(a/2)*sin(b/2)+(id==='wash'?.18*sin(a/4+b/8):0)
   });break;
  default:throw Error('Unknown brush motif '+id);
 }
 return {kind:'mask',width,height:width,alpha:alpha.map(v=>Math.round(v*255)/255)};
}
