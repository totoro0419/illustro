import { pageIndex } from './hash';

export class PagedMap<K extends string,V>{
  #pages:ReadonlyMap<number,ReadonlyMap<K,V>>;readonly size:number;
  #flat:ReadonlyMap<K,V>|undefined;
  constructor(pages:ReadonlyMap<number,ReadonlyMap<K,V>>=new Map(),size=0){
    this.#pages=pages;this.size=size;Object.freeze(this);
  }
  static empty<K extends string,V>(){return new PagedMap<K,V>();}
  // A restored layer table is normally read only. Keep one private index for
  // navigation and build the copy-on-write pages only on the first edit.
  static fromMap<K extends string,V>(values:ReadonlyMap<K,V>){
    const flat=new Map(values);
    const result=new PagedMap<K,V>(new Map([[0,flat]]),flat.size);
    result.#flat=flat;
    return result;
  }
  #expand(){
    if(!this.#flat)return;
    const pages=new Map<number,Map<K,V>>();
    for(const [key,value] of this.#flat){
      const index=pageIndex(key);
      let page=pages.get(index);
      if(!page)pages.set(index,page=new Map());
      page.set(key,value);
    }
    this.#pages=pages;
    this.#flat=undefined;
  }
  get(key:K){return this.#flat?this.#flat.get(key):this.#pages.get(pageIndex(key))?.get(key);}
  // Callers that do not require canonical serialization order avoid a
  // temporary array of pairs and its sort. Never expose the backing maps.
  forEachValue(visit:(value:V)=>void){
    for(const page of this.#pages.values())for(const value of page.values())visit(value);
  }
  someValue(test:(value:V)=>boolean){
    for(const page of this.#pages.values())for(const value of page.values())if(test(value))return true;
    return false;
  }
  entries():readonly (readonly [K,V])[]{
    const values:Array<readonly [K,V]>=[];for(const page of this.#pages.values())for(const entry of page)values.push(entry);
    values.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);return Object.freeze(values);
  }
  keys():readonly K[]{return Object.freeze(this.entries().map(([key])=>key));}
  edit(){return new PagedMapEdit(this);}
  _copyPage(i:number){this.#expand();return new Map(this.#pages.get(i)??[]);}
  _with(changed:ReadonlyMap<number,ReadonlyMap<K,V>>,size:number){
    this.#expand();
    const pages=new Map(this.#pages);for(const [i,p] of changed)pages.set(i,p);
    return new PagedMap<K,V>(pages,size);
  }
}
export class PagedMapEdit<K extends string,V>{
  readonly #changed=new Map<number,Map<K,V>>();#count:number;
  constructor(readonly base:PagedMap<K,V>){this.#count=base.size;}
  set(key:K,value:V){
    const i=pageIndex(key);let p=this.#changed.get(i);
    if(!p){p=this.base._copyPage(i);this.#changed.set(i,p);}
    if(!p.has(key))this.#count++;p.set(key,value);
  }
  delete(key:K){
    const index=pageIndex(key);
    let page=this.#changed.get(index);
    if(!page){
      if(this.base.get(key)===undefined)return false;
      page=this.base._copyPage(index);
      this.#changed.set(index,page);
    }
    if(!page.delete(key))return false;
    this.#count--;
    return true;
  }
  commit(){return this.#changed.size?this.base._with(this.#changed,this.#count):this.base;}
}
