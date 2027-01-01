import type {FoundationPreset} from '@illustro/brush-rt';

/** Display-only grouping: does not alter saved brush presets or stroke records. */
export type BrushCatalogGroup='basic'|'all'|'ink'|'sketch'|'paint'|'eraser'|'user'|'other'|'favorites'|'recent';
const foundationGroups:Readonly<Record<string,BrushCatalogGroup>>={
 'foundation-g-pen':'ink',
 'foundation-round-pen':'ink',
 'foundation-technical':'ink',
 'foundation-pencil':'sketch',
 'foundation-marker':'paint',
 'foundation-hard-eraser':'eraser',
 'foundation-soft-eraser':'eraser',
 'illustro-fine-liner-v1':'ink',
 'illustro-soft-pencil-v1':'sketch',
 'illustro-opaque-marker-v1':'paint',
 'illustro-airbrush-v1':'paint'
};
export function brushCatalogGroup(preset:FoundationPreset,isUser:(id:string)=>boolean):BrushCatalogGroup{
 if(isUser(preset.id))return 'user';
 return foundationGroups[preset.id]??(['ink','ink','sketch','paint','paint','paint','paint','paint','paint','other','other','other','other','other','eraser'] as const)[groups.indexOf(preset.category)]??'other';
}
// Match the same kana in full-width, half-width, hiragana and katakana.
const searchKey=(text:string)=>text.normalize('NFKC').toLowerCase()
 .replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
export function filterBrushCatalog(
 presets:readonly FoundationPreset[],
 {query='',group='all',isUser,favoriteIds=[],recentIds=[]}:{query?:string;group?:BrushCatalogGroup;isUser:(id:string)=>boolean;favoriteIds?:readonly string[];recentIds?:readonly string[]}
):FoundationPreset[]{
 const term=searchKey(query.trim());
 const filtered=presets.filter(p=>{
  if(group==='favorites'&&!favoriteIds.includes(p.id))return false;
  if(group==='recent'&&!recentIds.includes(p.id))return false;
  if(group==='basic'&&!term&&(!coreNames.includes(p.name)||isUser(p.id)))return false;
  if(group.startsWith('cat:')&&(isUser(p.id)||studioCategory(p)!==group.slice(4)))return false;
  if(!group.startsWith('cat:')&&group!=='basic'&&group!=='all'&&group!=='favorites'&&group!=='recent'&&brushCatalogGroup(p,isUser)!==group)return false;
  if(!term)return true;
  return [p.name,p.category,p.purpose,p.id]
    .some(value=>searchKey(value).includes(term));
 });
 if(group==='basic')return filtered.sort((a,b)=>coreNames.indexOf(a.name)-coreNames.indexOf(b.name));
 if(group==='favorites')return filtered.sort((a,b)=>favoriteIds.indexOf(a.id)-favoriteIds.indexOf(b.id));
 return group==='recent'?filtered.sort((a,b)=>recentIds.indexOf(a.id)-recentIds.indexOf(b.id)):filtered;
}

export const groups=['基本ペン','線画・特殊ペン','鉛筆・下描き','基本塗り','エアブラシ・陰影','水彩','厚塗り・油彩','混色・パステル','人物・髪','植物','背景・自然','光・天候','装飾','紙・特殊質感','消しゴム'];
const coreNames=['Gペン','丸ペン','アニメ線画','鉛筆','ラフ鉛筆','ベタ塗り','マーカー','エアブラシ','透明水彩','平筆','混色筆','指先'];
export function studioCategory(p:FoundationPreset){
 if(p.id.startsWith('foundation-'))return groups[({ink:0,sketch:2,paint:3,eraser:14} as Record<string,number>)[foundationGroups[p.id]!]!]??p.category;
 return p.category;
}
