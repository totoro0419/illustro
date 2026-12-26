// Extra checks for the extended, fresh-profile browser run. Operate only through the UI.
import assert from 'node:assert/strict';

export async function exerciseEditing({page,click,attr,edit,drag,pixels,x,y}){
  const key=page.keyboard;
  const button=name=>page.getByRole('button',{name,exact:true});
  const revision=()=>attr('revision-id');
  const selected=()=>attr('selected-layer-id');
  const current=()=>page.evaluate(()=>window.__illustroPerformance.probe().controller.selectedLayer.opacity);
  const rows=()=>page.locator('#layerPageList .layer-row[data-layer-id]').evaluateAll(es=>es.map(e=>e.dataset.layerId));

  await click('#paint');
  await click('#studioLayerTarget');
  await edit(()=>click('#addLayerPage'));
  const first=await selected();
  await click('#paint');
  await edit(()=>drag(x-50,y,100,0));
  let initial=await pixels();assert(initial.painted>0);
  const preset=await attr('selected-preset-id');
  await key.down('e');assert.notEqual(await attr('selected-preset-id'),preset);
  await key.up('e');assert.equal(await attr('selected-preset-id'),preset);
  await key.down('Alt');assert.equal(await attr('selected-tool'),'eyedropper');
  await key.up('Alt');assert.equal(await attr('selected-tool'),'brush');
  await edit(()=>key.press('Control+z'));
  assert.equal((await pixels()).painted,0);
  await edit(()=>key.press('Control+Shift+z'));
  assert.deepEqual(await pixels(),initial);
  console.log('Temporary tools and keyboard history OK');

  await edit(()=>drag(x-50,y+45,100,0));
  initial=await pixels();
  await click('#studioStroke');
  const opacitySlider=page.locator('#strokePage [data-stroke-density]');
  await opacitySlider.press('ArrowLeft');await opacitySlider.press('ArrowLeft');
  await page.locator('#strokePage output').filter({hasText:'仮表示中'}).waitFor();
  await edit(()=>click('#strokePage [data-edit=style]'));
  assert.notDeepEqual(await pixels(),initial);
  await edit(()=>click('#undo'));assert.deepEqual(await pixels(),initial);
  console.log('Stroke replay, commit and undo OK');

  await click('#studioLayerTarget');
  await edit(()=>click('[data-layer-command=duplicateLayer]:visible'));
  const second=await selected();assert.notEqual(first,second);
  assert.deepEqual(await pixels(),initial);
  const list=await rows();
  assert.deepEqual(list.slice(0,2),[second,first]);
  await edit(()=>page.locator('#layerPageList .layer-grip').first().press('ArrowDown'));
  assert.deepEqual((await rows()).slice(0,2),[first,second]);
  await click('#layerPageList .layer-row[data-layer-id="'+first+'"]');
  assert.equal(await selected(),first);
  const opacity=page.locator('#layerOpacity');
  await edit(()=>opacity.press('ArrowLeft'));
  assert((await current())<1);
  await edit(()=>click('#undo'));assert.equal(await current(),1);
  console.log('Duplicate, reorder, select and layer opacity OK');

  const painted=await pixels(),head=await revision();
  const resources=[];
  for(let i=0;i<2;i++){
    const choose=page.locator('button:visible').filter({hasText:/^(種類を選ぶ|ガウスぼかし ▾)$/}).first();
    if(!await choose.isVisible()){
      if(!await page.isVisible('[data-command=filters]'))await click('#studioEffects');
      await click('[data-command=filters]:visible');
    }
    const canvases=page.locator('.surface canvas');
    const count=await canvases.count();
    await choose.click();
    await click('.effect-library button:has([data-kind=gaussian]):visible >> nth=0');
    await canvases.nth(count).waitFor({state:'attached'});
    await click('#draftChoice button:text-is("破棄")');
    await canvases.nth(count).waitFor({state:'detached'});
    assert.equal(await canvases.count(),count);
    assert.equal(await page.locator('output:visible').filter({hasText:'キャンバスにプレビュー中'}).count(),0);
    assert.equal(await revision(),head);
    assert.deepEqual(await pixels(),painted);
    resources.push(await page.locator('.surface canvas').count());
  }
  assert.equal(resources[0],resources[1]);
  console.log('Effect preview/discard OK, viewport canvases',resources);

  await click('#paint');
  for(const [i,id] of ['wet-01','wet-14','illustro-fine-lock-v1'].entries()){
    if(!await page.isVisible('[data-brush-id]:visible >> nth=0'))await click('#studioBrush');
    if(await page.isVisible('#quickBrushManage'))await click('#quickBrushManage');
    if(await page.locator('#brushGroup').inputValue()!=='all'){
      await button('分類').click();await click('[data-group=all]:visible');
    }
    await click('[data-brush-id="'+id+'"]:visible');
    assert.equal(await page.locator('#brush').inputValue(),id);
    const old=await pixels();
    const start=performance.now();
    await edit(()=>drag(x-70,y-105+i*35,140,10));
    const ms=Math.round(performance.now()-start),result=await pixels();
    assert(result.painted>old.painted,id);
    await edit(()=>click('#undo'));assert.deepEqual(await pixels(),old);
    await edit(()=>click('#redo'));assert.deepEqual(await pixels(),result);
    assert.equal(await page.locator('.illustro-waiting-ink').count(),0);
    console.log(id,{ms,...result});
  }
  await click('#paint');
}
