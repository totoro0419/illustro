import {createHash} from 'node:crypto';
import {brushSheet} from './brushSheet';
import {defineConfig,type Plugin} from 'vite';

function m05OfflineAssetManifest():Plugin{
  return {
    name:'m05-offline-asset-manifest',
    generateBundle(_options,bundle){
      // Vite bundle keys exclude files copied verbatim from public/. The editor logo is required offline.
      const assets=[...new Set([...Object.keys(bundle).filter(name=>!name.endsWith('.map')),'brand/illustro-logo.png','brand/illustro-logo-canvas-soft.webp'])].sort();
      this.emitFile({type:'asset',fileName:'offline-assets.json',source:JSON.stringify({version:1,assets})});
    },
  };
}

export default defineConfig(({command,mode})=>{
 const sheet=command==='build'&&mode!=='test'?brushSheet():null;
 const file=sheet?'brushes-'+createHash('sha256').update(sheet.bytes).digest('hex').slice(0,12)+'.webp':'';
 return {define:{__BRUSH_SHEET__:JSON.stringify(file),__BRUSH_INDEX__:JSON.stringify(sheet?.ids??[])},plugins:[{
  name:'brush-preload',
  buildStart(){if(sheet)this.emitFile({type:'asset',fileName:file,source:sheet.bytes});},
  transformIndexHtml(){
   if(!sheet)return html;
   return [{tag:'link',attrs:{rel:'preload',as:'image',href:'./'+file},injectTo:'head-prepend' as const}];
  }
 } as Plugin,m05OfflineAssetManifest()]};
});
