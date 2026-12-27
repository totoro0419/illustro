// Pack small transient UI fragments only. No frames, artwork, or editor state.
const fs=require('node:fs'),path=require('node:path');
const out=path.resolve(process.argv[2]);
const {createCanvas,loadImage}=require(require.resolve('@napi-rs/canvas',{paths:[out]}));
const input=JSON.parse(fs.readFileSync(0,'utf8'));
fs.mkdirSync(out+'/plates/controls',{recursive:true});
const bound=(n,l,h)=>Math.min(h,Math.max(l,n));
async function pack(name,{clips,routes}){
  const steps=[];
  let page=0,x=0,y=0,high=0,sheet=createCanvas(1540,980);
  function save(){
    const cut=createCanvas(1540,y+high);
    cut.getContext('2d').drawImage(sheet,0,0);
    fs.writeFileSync(out+'/plates/controls/'+name+(page++)+'.webp',cut.toBuffer('image/webp',90));
    x=y=high=0;sheet=createCanvas(1540,980);
  }
  for(const [key,label,rect,file] of clips){
    const [l,t,w,h]=rect;
    if(key.startsWith('@')){steps.push([key,label]);continue}
    const img=await loadImage(file);
    const [W,H]=name==='wide'?[1400,930]:name==='phone'?[390,830]:[820,390];
    if(Math.abs(img.width/W-img.height/H)>.005)throw Error('Unexpected dimensions '+file);
    const cw=Math.min(W,Math.max(166,w+36)),ch=Math.min(H,Math.max(112,h+58));
    const left=bound(l+w/2-cw/2,0,W-cw),top=bound(t+h/2-ch/2,0,H-ch);
    const k=Math.min(1.5,670/cw);
    const dw=Math.round(cw*k),dh=Math.round(ch*k);
    if(x+dw>1540){x=0;y+=high+3;high=0}
    if(y+dh>980)save()
    sheet.getContext('2d').drawImage(img,left*img.width/W,top*img.height/H,cw*img.width/W,ch*img.height/H,x,y,dw,dh);
    // Reference viewport, target and local panel extent measured in CSS px.
    steps.push([key,label,page,x,y,dw,dh,W,H,l,t,w,h,...[left,top,cw,ch].map(v=>Math.round(v*10)/10)]);
    x+=dw+3;high=Math.max(high,dh)
  }
  save();
  fs.writeFileSync(out+'/'+name+'.json',JSON.stringify({routes,steps})+'\n')
  console.log(name,steps.length,page)
}
(async()=>{for(const name of Object.keys(input))await pack(name,input[name])})().catch(e=>{console.error(e);process.exitCode=1})
