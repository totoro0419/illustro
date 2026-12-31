import {revealThumb} from './homeMotion';
import type {WorkEntry} from '../persistence/workLibrary';
import {icon} from './icons';

// Diagram of the view frame, its angle control and independent colour layers.
// Its coordinates also define the erase mask and the tapering path.
const diagram=`<svg viewBox="0 0 520 310" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="ihDusk" x1="0" y1="0" x2=".22" y2="1">
      <stop stop-color="#384261"/><stop offset=".49" stop-color="#7673b2"/><stop offset="1" stop-color="#efbda5"/>
    </linearGradient>
    <linearGradient id="ihLight" x2=".8" y2="1">
      <stop stop-color="#71d3ed"/><stop offset=".5" stop-color="#8b8cff"/><stop offset="1" stop-color="#c681de"/>
    </linearGradient>
    <clipPath id="ihPageClip"><rect x="64" y="34" width="392" height="242"/></clipPath>
    <mask id="ihErase"><rect width="520" height="310" fill="white"/><path d="M210 246 Q262 170 335 152" fill="none" stroke="black" stroke-width="38" stroke-linecap="round"/></mask>
  </defs>
  <g class="ih-page">
    <path class="ih-layer-base" d="M64 34h392v242H64z" fill="#a3a8b2"/>
    <g clip-path="url(#ihPageClip)">
      <path fill="url(#ihDusk)" d="M64 34h392v242H64z"/>
      <path fill="url(#ihLight)" opacity=".9" d="M45 145C153 14 192 117 317 49S476 30 492 21V4H41Z"/>
      <path fill="url(#ihLight)" opacity=".65" d="M52 156C201 4 180 167 451 9Q267 88 230 76T52 156Z"/>
      <circle cx="334" cy="113" r="49" fill="#ffce9e"/>
      <path fill="#fff6df" d="M51 110h135q15-18 44-13 46-6 58 7h71l55 2-170 4-15 4zm243 29h29q19-10 36-5 12-16 48-11l68 1v10z"/>
      <path fill="#9391b7" d="M42 183 152 120l20 6 44-26 76 42 31 8 29-10 111 58v81H43"/>
      <path fill="#f6f5ff" d="m171 126 45-26 49 27-44-14 10 12-25-8-23 16 5-8z"/>
      <path fill="#565578" d="m52 140 55-3 52 20 45 4 41 21 37 11 24 19H42z"/>
      <path fill="#f1d3bf" d="M64 193h392v97H64z"/>
      <path fill="#ffecc4" d="m324 193 49 2-56 5 66 3-77 4 28 3-58 5 87 2-42 7 25 1-26 24z"/>
      <path fill="#958fa5" d="m63 196 150 1-80 4 151 4-86 4 64 3-65 9 97 3-143 10H63zm215 68 80-16-92-6 146-32 63 16-8 78H216z"/>
      <g class="ih-layer-ink">
        <path fill="#474862" d="m246 197 55-15 57-25 32-25 70-15v83z"/>
        <path fill="#22283b" d="m309 206 50-13 51-33 56-6 1 51zm-265-7 73 2 62 31 62 13 25 21 73-13 97-48 42-7v86H51z"/>
        <g fill="#22283b" id="ihPine"><path d="M99 239v-92l-9 33 5-2-15 29 10-3-22 30 26-5v10h11v-13l22 9-18-30 8 3-14-30 5 2-9-33z"/></g>
        <use href="#ihPine" transform="translate(72 65) scale(.74)"/><use href="#ihPine" transform="translate(-56 -50) scale(1.22)"/>
        <use href="#ihPine" transform="translate(345 54) scale(.88)"/><use href="#ihPine" transform="translate(368 -7) scale(.77)"/>
      </g>
      <path class="ih-pen-path" d="M98 215C199 120 163 288 319 138Q376 82 429 96Q399 80 351 96C271 137 230 207 185 186Q129 152 98 215" fill="#223760"/>
    </g>
    <g class="ih-handles" stroke="#485369" fill="#fff" stroke-width="2">
      <path d="M64 34h392v242H64zM260 34V14" fill="none"/>
      <circle cx="260" cy="14" r="6"/>
      <path d="M59 29h10v10H59zM451 29h10v10h-10zM451 271h10v10h-10zM59 271h10v10H59z"/>
    </g>
    <g class="ih-eraser" fill="none" stroke="#22283b" stroke-width="2"><circle r="19" cx="335" cy="152"/></g>
  </g>
</svg>`;

export const standardSizes=[['標準',512,384],['正方形',2048,2048],['縦長',1080,1920],['フルHD',1920,1080],['高解像度',2048,1536],['正方形 大',4000,4000]] as const;

export const homeStart=`<section class="ih-screen ih-home" data-ih-screen="home" aria-labelledby="ihHomeTitle">
  <div class="ih-main-grid">
    <div class="ih-welcome">
      <h1 id="ihHomeTitle">制作を始める</h1>
      <button type="button" id="ihContinue" hidden>
        <span id="ihCover"></span>
        <span class="ih-resume-info"><span id="ihResumeLabel"></span><strong data-user-content id="ihResumeName"></strong><small id="ihResumeTime"></small></span>
        <span class="ih-resume-arrow" aria-hidden="true">→</span>
      </button>
      <div class="ih-home-actions">
        <button type="button" id="ihStart" class="ih-solid-button">${icon('plus')}新しい作品</button>
        <button type="button" id="ihSelectFile">${icon('open')}ファイルから開く</button>
      </div>
      <div class="ih-quick-sizes">
        <h2>サイズから選ぶ</h2>
        <button type="button" id="ihRecentSize" hidden><span aria-hidden="true"><i></i></span>前回と同じ<small></small></button>
        ${standardSizes.slice(1,4).map(([title,width,height])=>`<button type="button" data-ih-size="${width}x${height}">
          <span aria-hidden="true"><i style="aspect-ratio:${width}/${height};${width>height?'width':'height'}:24px"></i></span>
          ${title}<small>${width} × ${height} px</small>
        </button>`).join('')}
      </div>
      <p id="ihHomeSaveState" class="ih-save-status" role="status"></p>
    </div>
    <div class="ih-onboarding">
      <button type="button" id="ihFeatureVisual" aria-labelledby="ihFeatureTitle">${diagram}</button>
      <div class="ih-tip-controls">
        <button type="button" id="ihFeatureMore"><strong id="ihFeatureTitle"></strong><span aria-hidden="true"> ›</span></button>
        <button type="button" id="ihFeaturePrev" aria-label="前の機能">←</button>
        <span id="ihFeatureCounter"></span>
        <button type="button" id="ihFeatureNext" aria-label="次の機能">→</button>
      </div>
      <p id="ihFeatureSummary"></p>
    </div>
  </div>
  <section id="ihRecent" hidden>
    <header><h2>最近の作品</h2><button type="button" id="ihMyWorks">すべて見る <span aria-hidden="true">→</span></button></header>
    <div id="ihRecentList"></div>
  </section>
</section>`;

// A bounded selection, without sorting a copy of the entire catalogue at startup.
export function newestOthers(works:readonly WorkEntry[],exclude:string|null){
  const result:WorkEntry[]=[];
  for(const work of works){
    if(work.documentId===exclude)continue;
    const index=result.findIndex(entry=>entry.updatedAt<work.updatedAt);
    if(index===-1&&result.length===4)continue;
    result.splice(index<0?result.length:index,0,work);
    if(result.length>4)result.pop();
  }
  return result;
}

export function recentStrip(
  section:HTMLElement,
  open:(id:string,button:HTMLButtonElement)=>void,
  preview:(work:WorkEntry)=>string|undefined
){
  const list=section.querySelector('#ihRecentList')!;
  const entries=new Map<string,{button:HTMLButtonElement;title:HTMLElement;cover:HTMLElement}>();
  return (works:readonly WorkEntry[])=>{
    section.hidden=!works.length;
    for(const [id,row] of entries)if(!works.some(work=>work.documentId===id)){
      row.button.remove();entries.delete(id);
    }
    works.forEach((work,i)=>{
      const id=work.documentId;
      let row=entries.get(id);
      if(!row){
        const button=document.createElement('button'),title=document.createElement('strong'),cover=document.createElement('span');
        button.type='button';button.onclick=()=>open(id,button);
        title.dataset.userContent='';button.append(cover,title);
        row={button,title,cover};entries.set(id,row);
      }
      const {button,title,cover}=row;
      if(title.textContent!==work.name)title.textContent=work.name;
      if(list.children[i]!==button)list.insertBefore(button,list.children[i]??null);
      const url=preview(work);
      if(url&&cover.querySelector('img')?.src!==url){
        const image=new Image();image.alt='';revealThumb(image);image.src=url;cover.replaceChildren(image);
      }else if(!url)cover.replaceChildren();
    });
  };
}
