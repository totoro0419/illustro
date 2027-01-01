// COAST_STUDY=1 node scripts/adaptive-workspace/portrait.mjs <base> <out>
// Wet media and precision shapes through the same public tools as Signal.
import assert from 'node:assert/strict';
export async function coastStudy({p,$,click,lasso,lines,add,paint,oval,shot,png,ready,opening}){
 const brush=async(id,size)=>{
   await click('#paint');
   if(!await p.isVisible('[data-brush-id]:visible >> nth=0'))await click('#studioBrush');
   if(await p.isVisible('#quickBrushManage'))await click('#quickBrushManage');
   if(await $('#brushGroup').inputValue()!=='all'){
     await p.getByRole('button',{name:'分類',exact:true}).first().click();
     await click('[data-group=all]:visible');
   }
   await click('[data-brush-id="'+id+'"]:visible');
   assert.equal(await $('#brush').inputValue(),id);
   await click('#sizeNumber');
   for(const digit of String(size))await click('#studioNumberPad [data-key="'+digit+'"]');
   await click('#studioNumberPad [data-key=ok]');
   assert.equal(Number(await $('#sizeNumber').inputValue()),size);
   console.log(id,size);
 };
 const dusk='263656',teal='638FA1',sand='FBA675',ivory='FFF2CF',rock='14253C';
 await lasso();await paint(dusk,'M0 0 H640 V640 H0');
 await brush('wet-01',154);
 await lines(teal,'M15 166 Q286 119 629 161','M610 240 Q257 197 18 225');
 await lines('F08079','M25 318 Q281 243 633 276','M635 307 Q330 327 16 339');
 await lines('A4B8BF','M28 417 Q256 363 631 423');
 await brush('wet-26',84);
 await lines('FFB388','M129 314 Q386 251 610 310');
 await shot('wash');
 await add();await lasso();
 await paint(ivory,oval(426,236,72));
 await paint('DC7872','M36 312 L136 249 L184 278 L249 254 L376 319 L514 257 L637 285 L640 362 H0');
 await paint('735778','M0 275 L119 324 L282 288 L372 327 L469 307 L641 222 V370 H0');
 await paint('405577','M0 219 L155 297 L203 300 L344 360 L518 337 L640 308 V373 H0');
 await paint('384969','M0 373 H640 V640 H0');
 await brush('wet-14',36);
 await lines('86ADBA','M45 414 Q200 394 491 411','M533 449 Q344 436 13 458','M188 502 Q351 486 603 494');
 await lines(sand,'M562 389 Q467 379 318 389','M353 410 Q414 404 487 408','M478 435 L386 439','M379 466 L502 457');
 await brush('wet-02',9);
 await lines(ivory,'M366 388 L471 387','M431 398 L492 395','M392 417 L453 419','M408 451 L463 446','M381 479 L416 476','M424 495 L440 494');
 await add();await lasso();
 await paint(rock,'M0 461 Q195 486 235 544 L298 568 L478 588 L640 520 V640 H0','M640 412 L558 394 L493 393 L608 374 L640 341');
 await paint(rock,'M325 408 L274 406 L288 418 L339 419 L358 405','M313 406 L314 326 L317 326 L318 408');
 await paint(ivory,'M311 337 Q297 370 281 396 L310 398','M320 350 Q332 373 346 397 L321 395');
 await paint(sand,'M319 354 L321 396 L334 396');
 await brush('illustro-fine-lock-v1',20);
 await lines(rock,'M81 531 Q105 435 43 367','M72 528 Q99 454 147 414','M176 579 Q162 518 214 470','M581 608 Q604 521 553 481','M580 595 Q564 523 624 427');
 await lines('BB7474','M75 509 Q52 448 22 413','M147 532 Q140 500 182 444','M580 591 Q573 556 533 518');
 await shot('coast');await png('Dusk');
 await p.waitForSelector('#saveState[data-autosave-pending=false]',{state:'attached'});
 await click('#home');await p.waitForSelector('#ihContinue');await p.reload();
 await click('#ihContinue');await ready();await opening();await png('reopen');
}
