import {readFileSync, writeFileSync} from 'node:fs';
import '../prepare-r2-preview.mjs';

const baseNamespace = 'illustro-r2-preview';
const studio = process.argv.includes('--action-workspace-editor');
const namespace = process.argv.includes('--adaptive-workspace')?'illustro-adaptive-workspace':process.argv.includes('--integration-stage8')?'illustro-integration-stage8':process.argv.includes('--unified-engine')?'illustro-unified-engine':process.argv.includes('--stage8-engine')?'illustro-action-workspace-stage8-engine':process.argv.includes('--stage7')?'illustro-action-workspace-stage7':studio?'illustro-action-workspace-editor':'illustro-r2-ui-overhaul';
for (const file of [
  'src/persistence/workLibrary.ts', 'src/persistence/persistence.worker.ts',
  'src/export/rasterPresets.ts', 'src/assets/library.ts',
  'src/assets/referenceBoardStore.ts', 'src/assets/assetImportRecovery.ts',
  'src/assets/linkedImages.ts', 'src/selection/store.ts',
  'src/r2-preview-bootstrap.js', 'public/sw.js',
]) {
  const path = 'apps/editor/'+file;
  const original = readFileSync(path,'utf8');
  if (!original.includes(baseNamespace)) throw Error('Storage marker missing in '+path);
  let source = original.replaceAll(baseNamespace,namespace);
  if (file === 'src/r2-preview-bootstrap.js' && process.argv.includes('--adaptive-workspace')) {
    source="import './primeDrawing';\n"+source;
  }
  if (file === 'public/sw.js') {
    const cachePrefix = "const CACHE_PREFIX='"+namespace+"-';";
    if (!source.includes(cachePrefix)) throw Error('Unexpected service worker cache prefix');
    source = source.replace(cachePrefix,"const CACHE_PREFIX='illustro-preview-cache:"+namespace+":';");
  }
  writeFileSync(path,source);
}
const tileHistory='packages/brush-rt/src/history.worker.mjs';
const history=readFileSync(tileHistory,'utf8');
const historyName="'illustro-tile-history'";
if(history.split(historyName).length!==3)throw Error('Unexpected brush history storage markers');
writeFileSync(tileHistory,history.replaceAll(historyName,"'"+namespace+"-tile-history'"));
const html = 'apps/editor/index.html';
writeFileSync(html,readFileSync(html,'utf8').replace('Illustro R2 preview — 開発中',studio?'Illustro — 制作画面':'Illustro R2 — UI改善版'));
