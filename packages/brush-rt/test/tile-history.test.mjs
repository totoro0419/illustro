import test from 'node:test';
import assert from 'node:assert/strict';
import {TileHistory,reserveRaster,dropRasterReserve,retainDenseRaster,reverseDenseRaster,publicationLayer,spareLayer,strokeLayers} from '../dist/rt/tile-history.mjs';

function publish(h,plan){h.publish(plan);h.complete(plan);}
function harness(){
 let bound;const released=[],stored=new Map,archive={metrics:{},async put(id,pixels){stored.set(id,pixels);return {available:true};},async get(id){return stored.has(id)?{pixels:stored.get(id)}:{missing:true};},drop(ids){ids.forEach(id=>stored.delete(id));},destroy(){}};
 const gl={RGBA8:1,UNSIGNED_BYTE:1,TEXTURE_2D:1,RGBA:1,bindTexture(_,image){bound=image;},texSubImage2D(...args){bound.pixels.set(args.at(-1));}};
 const b={gl,layered:true,archiveIds:new Map,tiles:new Map,surface(){const image={pixels:new Uint8Array(65536)};image.t=image;return image;},copySurface(a,z){z.pixels.set(a.pixels);},release(image){released.push(image);}};
 b.zeroLayer=b.surface();const h=new TileHistory(b,{archive}),tile={key:'0,0',surfaceKey:'a',layer:[b.surface(),b.surface()],l:0,preset:{id:'p'},uncommittedOwner:1};b.tiles.set('a\0'+'0,0',tile);
 b.tile=(key,surfaceKey)=>{const q=surfaceKey+'\0'+key;let t=b.tiles.get(q);if(!t){t={key,surfaceKey,layer:[b.surface(),b.surface()],l:0,preset:{id:'p'},active:null};b.tiles.set(q,t);}return t;};
 const stroke=(id,value)=>{h.before(id,'0,0',tile,{id:'p'});tile.l=1-tile.l;tile.layer[tile.l].pixels.fill(value);tile.committedId=id;tile.preset={id:'p'};h.after(id,'0,0',tile);delete tile.uncommittedOwner;};
 return {b,h,tile,stroke,archive,stored,released};
}
test('adjacent strokes share the previous after image and copy only the changed tile',()=>{
 const {h,stroke}=harness();stroke(1,50);stroke(2,100);
 assert.equal(h.metrics.copies,2);assert.equal(h.patches.get(1).tiles.values().next().value.after.version,h.patches.get(2).tiles.values().next().value.before.version);
 assert.equal(h.versions.size,2);assert.equal(h.current.size,1);
});
test('mixed Undo/Redo prepares one final tile, keeps old layer readable, then publishes exactly',async()=>{
 const {h,stroke,tile}=harness();stroke(1,50);stroke(2,100);stroke(3,150);
 const plan=await h.prepare([{id:3,direction:'undo'},{id:2,direction:'undo'},{id:2,direction:'redo'}]);
 assert.equal(plan.staged.length,1);assert.equal(tile.layer[tile.l].pixels[0],150,'old layer remains authoritative until publication');
 publish(h,plan);assert.equal(tile.layer[tile.l].pixels[0],100);assert.equal(tile.committedId,2);assert.equal(h.patches.get(2).state,'applied');assert.equal(h.patches.get(3).state,'undone');
 const redo=await h.prepare([{id:3,direction:'redo'}]);publish(h,redo);assert.equal(tile.layer[tile.l].pixels[0],150);
});
test('cold snapshots restore identical bytes without creating a GPU history copy',async()=>{
 const {h,stroke,tile,stored,b}=harness();stroke(1,50);stroke(2,100);
 const before=h.patches.get(2).tiles.values().next().value.before.version;stored.set(before.id,before.gpu.pixels.slice());before.archived=true;h.gpuBytes-=65536;before.gpu=null;
 const copies=h.metrics.copies,plan=await h.prepare([{id:2,direction:'undo'}]);assert.ok(plan);h.publish(plan);
 assert.equal(tile.layer[tile.l].pixels[0],50);assert.equal(h.metrics.coldTiles,1);assert.equal(h.metrics.copies,copies);
});
test('an unavailable/corrupt archive never publishes a partly restored head',async()=>{
 const {h,stroke,tile}=harness();stroke(1,50);stroke(2,100);const v=h.patches.get(2).tiles.values().next().value.before.version;v.archived=true;v.gpu=null;
 assert.equal(await h.prepare([{id:2,direction:'undo'}]),null);assert.equal(tile.layer[tile.l].pixels[0],100);assert.equal(h.patches.get(2).state,'applied');assert.equal(h.busy,false);
});
test('Undo then paint releases the abandoned Redo images without touching the shared base',async()=>{
 const {h,stroke,tile,released}=harness();stroke(1,50);stroke(2,100);publish(h,await h.prepare([{id:2,direction:'undo'}]));h.drop([2]);stroke(3,200);
 assert.equal(tile.layer[tile.l].pixels[0],200);assert.equal(h.patches.has(2),false);assert.equal(h.metrics.copies,3);assert.equal(released.length,1);
 h.clear();assert.equal(h.gpuBytes,0);assert.equal(h.versions.size,0);assert.equal(h.patches.size,0);assert.equal(h.current.size,0);
});
test('empty Undo frees document GPU tiles and Redo recreates identical pixels',async()=>{
 const {h,b,stroke}=harness();stroke(1,77);const undo=await h.prepare([{id:1,direction:'undo'}]);publish(h,undo);assert.equal(b.tiles.size,0);assert.equal(h.current.get('a\0'+'0,0').version,null);
 const redo=await h.prepare([{id:1,direction:'redo'}]);assert.equal(b.tiles.get('a\0'+'0,0').layer[0].pixels[0],0,'old empty image remains visible while staged');publish(h,redo);const t=b.tiles.get('a\0'+'0,0');assert.equal(t.layer[t.l].pixels[0],77);assert.equal(t.committedId,1);
});
test('coverage-only interruption restores before pixels without completing an after image',async()=>{
 const {h,stroke,tile}=harness();stroke(1,50);h.before(2,'0,0',tile,{id:'p'});h.interrupt(2);
 const plan=await h.prepare([{id:2,direction:'undo'}]);assert.ok(plan);publish(h,plan);
 assert.equal(tile.layer[tile.l].pixels[0],50);assert.equal(h.patches.get(2).tiles.values().next().value.after,null);
 assert.equal(await h.prepare([{id:2,direction:'redo'}]),null,'Redo must regenerate the incomplete canonical suffix');assert.equal(h.busy,false);
});
test('partially committed stroke restores both completed and coverage-only tiles atomically',async()=>{
 const {h,b,stroke,tile}=harness();stroke(1,50);stroke(2,100);
 const other=b.tile('1,0','a');other.uncommittedOwner=2;h.before(2,'1,0',other,{id:'p'});h.interrupt(2);
 const plan=await h.prepare([{id:2,direction:'undo'}]);assert.ok(plan);assert.equal(tile.layer[tile.l].pixels[0],100);assert.equal(b.tiles.size,2);
 publish(h,plan);assert.equal(tile.layer[tile.l].pixels[0],50);assert.equal(b.tiles.size,1);assert.equal(await h.prepare([{id:2,direction:'redo'}]),null);
});
test('unsubmitted stroke has an empty reversible before patch and no snapshot copies',async()=>{
 const {h}=harness();h.interrupt(99);const plan=await h.prepare([{id:99,direction:'undo'}]);assert.ok(plan);assert.equal(plan.staged.length,0);publish(h,plan);
 assert.equal(h.metrics.copies,0);assert.equal(h.patches.get(99).state,'undone');assert.equal(await h.prepare([{id:99,direction:'redo'}]),null);h.drop([99]);assert.equal(h.patches.size,0);
});

test('resident Undo and Redo flip exact layer slots without a GPU copy',async()=>{
 const {h,b,stroke,tile}=harness();stroke(1,20);stroke(2,80);
 const copy=b.copySurface;let copies=0;
 b.copySurface=(a,z)=>{copies++;copy(a,z);};
 for(const [direction,value] of [['undo',20],['redo',80],['undo',20]]){
  publish(h,await h.prepare([{id:2,direction}]));
  assert.equal(tile.layer[tile.l].pixels[0],value);
 }
 assert.equal(copies,0);assert.equal(h.metrics.slotHits,3);
 h.drop([2]);stroke(3,130);stroke(4,145);
 publish(h,await h.prepare([{id:4,direction:'undo'},{id:3,direction:'undo'}]));
 assert.equal(tile.layer[tile.l].pixels[0],20);assert.equal(copies,3);
});

test('a first stroke reads transparent pixels and only allocates a second slot on overwrite',async()=>{
 const {b,h,tile}=harness();
 tile.layer[1]=null;
 b.overlayHoldIds=new Set([1]);
 const commit=(id,value)=>{
  h.before(id,tile.key,tile,tile.preset);
  const {source,target,next}=strokeLayers(b,tile,id);
  assert.notEqual(target,source);
  assert.notEqual(target,b.zeroLayer);
  target.pixels.fill(value);
  tile.l=next;tile.committedId=id;
  h.after(id,tile.key,tile);
  delete tile.uncommittedOwner;
  return source;
 };
 assert.equal(commit(1,44),b.zeroLayer);
 assert.equal(tile.layer[1],null);
 assert.equal(publicationLayer(b,tile),b.zeroLayer);
 b.overlayHoldIds.delete(1);
 const first=publicationLayer(b,tile);
 assert.equal(first.pixels[0],44);
 b.overlayHoldIds.add(2);
 assert.equal(commit(2,99),first);
 assert.equal(publicationLayer(b,tile),first);
 assert.equal(first.pixels[0],44);
 b.overlayHoldIds.delete(2);
 assert.equal(publicationLayer(b,tile).pixels[0],99);
 assert.equal(spareLayer(b,tile),first);
 publish(h,await h.prepare([{id:2,direction:'undo'}]));
 assert.equal(publicationLayer(b,tile).pixels[0],44);
 assert.equal(b.zeroLayer.pixels.some(Boolean),false);
});

test('a restored nonempty layer without a spare preserves its pixels across overwrite and undo',async()=>{
 const {b,h,tile}=harness();
 tile.layer[1]=null;delete tile.uncommittedOwner;
 tile.layer[0].pixels.fill(21);
 h.before(1,tile.key,tile,tile.preset);
 const {source,target,next}=strokeLayers(b,tile,1);
 assert.equal(source,tile.layer[0]);assert.equal(source.pixels[0],21);
 assert.equal(target,tile.layer[1]);assert.notEqual(target,source);
 target.pixels.fill(200);tile.l=next;tile.committedId=1;
 h.after(1,tile.key,tile);
 publish(h,await h.prepare([{id:1,direction:'undo'}]));
 assert.equal(publicationLayer(b,tile).pixels[0],21);
 publish(h,await h.prepare([{id:1,direction:'redo'}]));
 assert.equal(publicationLayer(b,tile).pixels[0],200);
});

test('GL versions share the published texture and detach before an overwrite, including empty Undo',async()=>{
 const {b,archive,released}=harness();
 b.tileFromHistory=(key,surfaceKey)=>({key,surfaceKey,layer:[null,null],l:0,active:null});
 const h=b.imageHistory=new TileHistory(b,{archive});
 const q='a\0'+'0,0',first=b.tiles.get(q);
 first.layer[1]=null;
 const draw=(id,value)=>{
  const t=b.tiles.get(q);
  h.before(id,t.key,t,{id});
  const write=strokeLayers(b,t,id);
  write.target.pixels.fill(value);
  t.l=write.next;t.committedId=id;
  h.after(id,t.key,t);delete t.uncommittedOwner;
  return write.target;
 };
 const go=async(ids,direction)=>{
  const plan=await h.prepare(ids.map(id=>({id,direction})));
  assert.ok(plan);publish(h,plan);
  const t=b.tiles.get(q);return t?.layer[t.l];
 };
 const a=draw(1,11),c=draw(2,22),d=draw(3,33);
 assert.equal(a.pixels[0],11);
 assert.equal(c.pixels[0],22);
 assert.equal(await go([3,2],'undo'),a);
 assert.equal(await go([1],'undo'),undefined);
 assert.equal(b.tiles.size,0);
 const plan=await h.prepare([{id:1,direction:'redo'}]);
 assert.equal(b.tiles.size,0);publish(h,plan);
 assert.equal(await go([2,3],'redo'),d);
 assert.equal(await go([3],'undo'),c);
 h.drop([3]);const e=draw(4,44);
 assert.equal(await go([4],'undo'),c);
 assert.equal(await go([4],'redo'),e);
 assert.equal(h.metrics.copies,0);assert.equal(h.metrics.hotTiles,0);
 assert.equal(h.metrics.installedImages,6);
 assert.equal(released.includes(e),false);
 h.clear();assert.equal(h.gpuBytes,0);assert.equal(released.includes(e),false);
 assert.equal(new Set(released).size,released.length);
});
test('evicting a shared snapshot releases archive ownership only, then reloads correctly',async()=>{
 const {b,archive,released,stored,tile}=harness();
 b.tileFromHistory=(key,surfaceKey)=>({key,surfaceKey,layer:[null,null],l:0});
 const h=b.imageHistory=new TileHistory(b,{archive});
 h.before(1,tile.key,tile,{});tile.committedId=1;
 tile.layer[tile.l].pixels.fill(61);h.after(1,tile.key,tile);
 const v=h.current.get('a\0'+'0,0').version,old=v.gpu;
 stored.set(v.id,old.pixels.slice());v.archived=true;v.evict=true;h.evict(v);
 assert.equal(released.includes(old),false);
 assert.equal(tile.layer[tile.l].pixels[0],61);
 publish(h,await h.prepare([{id:1,direction:'undo'}]));
 assert.equal(released.filter(i=>i===old).length,1);
 publish(h,await h.prepare([{id:1,direction:'redo'}]));
 const t=b.tiles.get('a\0'+'0,0');
 assert.equal(t.layer[t.l].pixels[0],61);
 assert.equal(h.metrics.coldTiles,1);
});

test('a parked flat-colour handle never becomes a writable history or paint destination',()=>{
 const {b,tile,released}=harness();
 const shared={swatch:{},pixels:new Uint8Array(4).fill(41)};
 tile.l=0;tile.layer=[b.surface(),shared];
 const target=spareLayer(b,tile);
 assert.notEqual(target,shared);assert.equal(released.at(-1),shared);
 tile.layer=[shared,null];tile.uncommittedOwner=4;
 const write=strokeLayers(b,tile,4);
 assert.equal(write.source,shared);
 assert.notEqual(write.target,shared);
});

test('a dense transform swaps only complete compatible layer pairs, within the device budget',()=>{
 const textures=new Set();
 const gl={createTexture(){const t={};textures.add(t);return t;},createFramebuffer:()=>({}),
  bindTexture(){},texParameteri(){},texStorage2D(){},bindFramebuffer(){},framebufferTexture2D(){},
  disable(){},clearColor(){},clear(){},getError:()=>0,isContextLost:()=>false};
 const liveTarget={w:3000,h:3000},layer='a';
 const b={gl,width:3000,height:3000,historyBudget:32*1024*1024,liveTarget,
  tiledPresentation:true,imageHistory:{gpuBytes:0},surfaceStack:[layer],
  surfaceStyles:new Map([[layer,{visible:true,opacity:1}]]),previews:new Map,dirtyConfirmed:new Set,
  tiles:new Map,presentationPyramid:{invalidate(){}},release(image){if(image)textures.delete(image.t);},
  tileFromHistory:(key,surfaceKey)=>({surfaceKey,key,l:0,layer:[null,null]})};
 const storage=new ArrayBuffer(160*65536);
 const tiles=Array.from({length:160},(_,i)=>{
  const key=i%16+','+Math.floor(i/16),cell=b.tileFromHistory(key,layer);
  cell.layer[0]={};b.tiles.set('a\0'+key,cell);
  return {key,pixels:new Uint8Array(storage,i*65536,65536)};
 });
 const patch={from:'rev1',to:'rev2',surfaceId:layer,tiles,storage},keys=new Set(tiles.map(t=>t.key));
 assert.equal(reserveRaster(b,layer),undefined);
 assert.equal(textures.size,0);
 b.historyBudget=64*1024*1024;
 const old=b.tiles.get('a\0'+'0,0');
 old.stroke={};
 assert.equal(reserveRaster(b,layer),undefined);
 old.stroke=null;
 assert.equal(reserveRaster(b,layer),true);
 dropRasterReserve(b);assert.equal(textures.size,0);
 gl.createFramebuffer=()=>null;
 gl.deleteTexture=t=>textures.delete(t);
 assert.equal(reserveRaster(b,layer),undefined);assert.equal(textures.size,0);
 gl.createFramebuffer=()=>({});
 assert.equal(reserveRaster(b,layer),true);
 assert.equal(textures.size,161);
 const mismatch=new Set(keys);mismatch.delete('0,0');mismatch.add('18,0');
 assert.equal(retainDenseRaster(b,patch,mismatch,new Set),undefined);
 assert.equal(liveTarget,b.liveTarget);
 const pair=retainDenseRaster(b,patch,keys,new Set);
 dropRasterReserve(b);
 const after=b.liveTarget;
 assert.notEqual(after,liveTarget);assert.notEqual(b.tiles.get('a\0'+'0,0'),old);
 const back={from:'rev2',to:'rev1',surfaceId:layer};
 assert.equal(reverseDenseRaster(b,{...back,to:'rev3'},pair),false);
 const styles=b.surfaceStyles;b.surfaceStyles=new Map(styles);
 assert.equal(reverseDenseRaster(b,back,pair),false);
 b.surfaceStyles=styles;
 assert.equal(reverseDenseRaster(b,back,pair),true);
 assert.equal(b.liveTarget,liveTarget);assert.equal(b.tiles.get('a\0'+'0,0'),old);
 assert.equal(reverseDenseRaster(b,back,pair),false);
 assert.equal(reverseDenseRaster(b,patch,pair),true);
 assert.equal(b.liveTarget,after);assert.equal(textures.size,161);

 // Paint on a different layer must not join the detachment list or
 // consume the budget reserved for the moving layer. Keep one cell
 // overlapping and one entirely outside the replaced patch.
 const extra=b.tileFromHistory('20,0','b'),overlap=b.tileFromHistory('0,0','b');
 extra.layer[0]={};overlap.layer[0]={};overlap.stroke=[{}];
 b.surfaceStack=[layer,'b'];b.surfaceStyles.set('b',{visible:true,opacity:1});
 const outside='b\0'+'20,0',inside='b\0'+'0,0';
 b.tiles.set(outside,extra);b.tiles.set(inside,overlap);
 let copied=0;
 gl.blitFramebuffer=()=>copied++;
 b.imageHistory.gpuBytes=65536;
 assert.equal(reserveRaster(b,layer),true);
 assert.equal(retainDenseRaster(b,patch,keys,new Set),undefined);
 b.imageHistory.gpuBytes=0;
 const mixed=retainDenseRaster(b,patch,keys,new Set);
 dropRasterReserve(b);
 assert.equal(copied,1);assert.equal(mixed.parked.size,160);
 assert.equal(mixed.parked.has(inside),false);
 for(const direction of [back,patch,back]){
  assert.equal(reverseDenseRaster(b,direction,mixed),true);
  assert.equal(b.tiles.get(outside),extra);
  assert.equal(b.tiles.get(inside),overlap);
 }
});
