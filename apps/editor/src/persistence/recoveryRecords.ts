import type {CorePersistenceSnapshotV1 as Snapshot} from '@illustro/core';
type Revision=Snapshot['revisions'][number];
type Layer=Revision['root']['layers'][number];
type Tile=Layer['surface']['tiles'][number];
type RecordLayer=Omit<Layer,'surface'>&{surface:{descriptor:Layer['surface']['descriptor'];tiles:(Tile|number)[]}};
type RecordRevision=Omit<Revision,'root'>&{root:Omit<Revision['root'],'layers'>&{layers:(RecordLayer|number)[]}};

// Auto-save only. Do not change portable files. Keep shared immutable layers
// and tiles shared across revisions. References are backward, by occurrence
// of the first literal, never by a lossy pixel or content comparison.
export function needsRecords(snapshot:Snapshot){
  if(snapshot.revisions.length>=96)return true;
  let visits=0;
  for(const revision of snapshot.revisions)for(const layer of revision.root.layers){
    visits+=layer.surface.tiles.length;
    if(visits>12000)return true;
  }
  return false;
}
export function* records(snapshot:Snapshot){
  const {revisions,blocks,mutationPages,...header}=snapshot;
  yield JSON.stringify(['header',header,blocks.length,mutationPages?.length??0,revisions.length])+'\n';
  for(const block of blocks)yield JSON.stringify(['block',block])+'\n';
  for(const page of mutationPages??[])yield JSON.stringify(['page',page])+'\n';
  const layers=new WeakMap<Layer,number>(),tiles=new WeakMap<Tile,number>();
  let layerId=0,tileId=0;
  for(const revision of revisions){
    const packed=revision.root.layers.map(layer=>{
      const known=layers.get(layer);if(known!==undefined)return known;
      layers.set(layer,layerId++);
      const entries=layer.surface.tiles.map(tile=>{
        const saved=tiles.get(tile);if(saved!==undefined)return saved;
        tiles.set(tile,tileId++);return tile;
      });
      return {...layer,surface:{...layer.surface,tiles:entries}};
    });
    yield JSON.stringify(['revision',{...revision,root:{...revision.root,layers:packed}}])+'\n';
  }
}
export function* recoveryParts(snapshot:Snapshot,limit:number){
  let part='';
  for(const line of records(snapshot)){
    let offset=0;
    while(offset<line.length){
      let end=Math.min(line.length,offset+limit-part.length);
      if(end<line.length&&/[\uD800-\uDBFF]/.test(line[end-1]!))end--;
      part+=line.slice(offset,end);offset=end;
      if(offset<line.length||part.length===limit){yield part;part='';}
    }
  }
  if(part)yield part;
}
function reference<T extends object>(items:T[],id:number){
  const value=items[id];
  if(!Number.isSafeInteger(id)||!value)throw Error('invalid recovery reference');
  return value;
}
export function recoveryReader(){
  let header:Omit<Snapshot,'blocks'|'revisions'|'mutationPages'>|undefined;
  let remaining='',blockCount=0,pageCount=0,revisionCount=0;
  const revisions:Revision[]=[],layers:Layer[]=[],tiles:Tile[]=[],blocks:Snapshot['blocks'][number][]=[],pages:NonNullable<Snapshot['mutationPages']>[number][]=[];
  function read(line:string){
    const [kind,value,b,p,r]=JSON.parse(line);
    if(!header){
      if(kind!=='header'||value?.schema!=='illustro.core.snapshot'||value.schemaVersion!==1||
        ![b,p,r].every(n=>Number.isSafeInteger(n)&&n>=0)||!r||r>100000)throw Error('invalid recovery header');
      header=value;blockCount=b;pageCount=p;revisionCount=r;return;
    }
    if(kind==='block'&&blocks.length<blockCount){blocks.push(value);return;}
    if(kind==='page'&&pages.length<pageCount){pages.push(value);return;}
    if(kind!=='revision'||revisions.length>=revisionCount)throw Error('invalid recovery record');
    const revision=value as RecordRevision;
    const unpacked=revision.root.layers.map(layer=>{
      if(typeof layer==='number')return reference(layers,layer);
      const entries=layer.surface.tiles.map(tile=>{
        if(typeof tile==='number')return reference(tiles,tile);
        tiles.push(tile);return tile;
      });
      const restored={...layer,surface:{...layer.surface,tiles:entries}};
      layers.push(restored);return restored;
    });
    revisions.push({...revision,root:{...revision.root,layers:unpacked}});
  }
  return {
    append(part:string){
      let start=0;
      for(let end=part.indexOf('\n');end>=0;end=part.indexOf('\n',start)){
        read(remaining+part.slice(start,end));remaining='';start=end+1;
      }
      remaining+=part.slice(start);
    },
    finish():Snapshot{
      if(!header||remaining||revisions.length!==revisionCount||blocks.length!==blockCount||pages.length!==pageCount)
        throw Error('incomplete recovery records');
      return {...header,revisions,blocks,...(pages.length?{mutationPages:pages}:{})};
    }
  };
}
