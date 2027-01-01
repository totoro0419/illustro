import type {CoreDocument,LayerId,LayerColorTag} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import type {EditorController} from '../controller';
import type {installShellUi} from '../ui/shellBehavior';

// Live getters are required: opening another work replaces both objects.
export type LayerHost={
  readonly controller:EditorController;
  readonly surface:BrushSurface|null;
  readonly documentReady:boolean;
  readonly busy:boolean;
  readonly shellUi:Pick<ReturnType<typeof installShellUi>,'setLayerPage'|'openBox'>;
  changeLayer:(label:string,change:(tx:ReturnType<CoreDocument['begin']>)=>boolean)=>void;
  renderLayers:()=>void;
};

export const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
export const layerTagNames:Record<LayerColorTag,string>={
  red:'赤',orange:'オレンジ',yellow:'黄',green:'緑',blue:'青',purple:'紫',
};

// Batch selection is presentation state. The active paint layer belongs to EditorController.
export class LayerListState{
  private artwork:CoreDocument|null=null;
  private signature:string|null=null;
  private anchor:LayerId|null=null;
  private readonly selected=new Set<LayerId>();
  private enabled=false;
  readonly collapsed=new Set<LayerId>();
  get ids():ReadonlySet<LayerId>{return this.selected;}
  get batchMode(){return this.enabled;}
  isCurrent(doc:CoreDocument){return doc===this.artwork&&this.signature!==null;}

  reconcile(doc:CoreDocument){
    if(this.artwork!==doc){
      this.artwork=doc;
      this.signature=null;
      this.enabled=false;
      this.anchor=null;
      this.selected.clear();
      this.collapsed.clear();
      return;
    }
    for(const id of this.selected)if(!doc.root.hasLayer(id))this.selected.delete(id);
    if(this.anchor&&!doc.root.hasLayer(this.anchor))this.anchor=null;
    for(const id of this.collapsed)if(!doc.root.layerGroups.some(group=>group.id===id))this.collapsed.delete(id);
  }
  needsRows(signature:string){
    if(this.signature===signature)return false;
    this.signature=signature;
    return true;
  }
  toggleBatch(){
    this.enabled=!this.enabled;
    this.selected.clear();
    this.anchor=null;
  }
  limitTo(shown:ReadonlySet<LayerId>){
    for(const id of this.selected)if(!shown.has(id))this.selected.delete(id);
    this.anchor=null;
  }
  select(id:LayerId,visible:readonly LayerId[],extend:boolean){
    if(!this.enabled||!this.artwork?.root.hasLayer(id))return;
    const anchor=this.anchor?visible.indexOf(this.anchor):-1,current=visible.indexOf(id);
    if(extend&&anchor>=0&&current>=0){
      for(let i=Math.min(anchor,current);i<=Math.max(anchor,current);i++)this.selected.add(visible[i]!);
    }else{
      if(!this.selected.delete(id))this.selected.add(id);
      this.anchor=id;
    }
  }
}
