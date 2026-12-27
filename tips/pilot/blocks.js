(()=>{
function pixels(c){return c.getContext('2d').getImageData(0,0,c.width,c.height).data}
function out(d,w,h){let c=init(w,h);ctx().putImageData(new ImageData(d,w,h),0,0);return c}
// The same diagonal swatch crosses each of the three flat colours.
const blocks=init(400,480);
dot(200,122,102,'#ef7851');
path('M24 458 L24 220 H208 V458 Z','#343866');
path('M140 458 L262 158 L384 458Z','#259d9b');
const light=init(400,480);
let g=ctx();
g.drawImage(blocks,0,0);
g.globalCompositeOperation='source-in';
path('M0 266L400 42V186L0 410Z M0 427L400 203V228L0 452Z','#ffad4a');
const s=pixels(light);
window.blocks=blocks;
window.blend=mode=>{
  const d=pixels(blocks);
  for(let i=0;i<d.length;i+=4)if(s[i+3])mixTip(d,i,s,.72*s[i+3]/255,{space:'encoded',mode,seed:1},0,0);
  return out(d,400,480)
};
})()
