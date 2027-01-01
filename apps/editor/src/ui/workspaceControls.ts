import {forwardAccess} from './accessReasons';
import {bindDrawingRecall} from './drawingRecall';
import {bindPrecisionRange} from './precisionRange';
import {numericUnit} from './numericEditing';
import {installSettingBindings} from './settingBindings';
import {blendArtworkPixel} from '@illustro/brush-rt';
import {LAYER_BLEND_MODES} from '@illustro/core';
import {icon} from './icons';
import {installOperationIcons} from './operationIcons';

let nextList = 0;
const blendSamples=new Map<string,ImageData>();
let sphereReference:{base:ImageData;overlay:ImageData}|undefined;
function sphereLayers(){
 if(sphereReference)return sphereReference;
 const canvas=document.createElement('canvas');canvas.width=112;canvas.height=64;
 const c=canvas.getContext('2d')!;
 // One material sphere, neutral surroundings, a contact shadow. The
 // untouched sphere is on the left; the same sphere is composited on the right.
 c.fillStyle='#d8dddf';c.fillRect(0,0,112,64);
 for(const cx of [28,84]){
  c.save();c.translate(cx,0);c.scale(1,.34);
  const shadow=c.createRadialGradient(3,154,2,3,154,25);shadow.addColorStop(0,'rgba(31,43,61,.38)');shadow.addColorStop(1,'rgba(31,43,61,0)');
  c.fillStyle=shadow;c.fillRect(-26,125,58,58);c.restore();
  c.beginPath();c.arc(cx,30,23,0,Math.PI*2);
  const material=c.createRadialGradient(cx-9,20,1,cx+4,34,28);
  material.addColorStop(0,'#f8dcab');material.addColorStop(.36,'#e4af78');material.addColorStop(.75,'#9e655a');material.addColorStop(1,'#463954');
  c.fillStyle=material;c.fill();
 }
 const base=c.getImageData(0,0,112,64);
 c.clearRect(0,0,112,64);c.save();c.beginPath();c.arc(84,30,23,0,Math.PI*2);c.clip();
 const shadow=c.createLinearGradient(65,12,102,52);shadow.addColorStop(0,'rgba(59,75,199,0)');shadow.addColorStop(.4,'rgba(88,85,214,.25)');shadow.addColorStop(1,'rgba(65,70,177,.94)');
 c.fillStyle=shadow;c.fillRect(61,7,46,46);
 const light=c.createRadialGradient(75,17,1,75,17,28);light.addColorStop(0,'rgba(255,215,65,.96)');light.addColorStop(.45,'rgba(246,181,57,.55)');light.addColorStop(1,'rgba(246,181,57,0)');
 c.fillStyle=light;c.fillRect(61,7,46,46);c.restore();
 return sphereReference={base,overlay:c.getImageData(0,0,112,64)};
}
export function blendSample(mode:(typeof LAYER_BLEND_MODES)[number]){
 const sample=document.createElement('canvas');sample.width=112;sample.height=64;sample.ariaHidden='true';sample.dataset.blendSample=mode;sample.dataset.previewArt='sphere';
 const ctx=sample.getContext('2d')!;
 let img=blendSamples.get(mode);
 if(!img){
  const {base,overlay}=sphereLayers();img=ctx.createImageData(112,64);img.data.set(base.data);
  const pixel=new Uint8ClampedArray(4),ink=new Uint8Array(4);
  for(let y=0;y<64;y++)for(let x=0;x<112;x++){
   const at=(y*112+x)*4,alpha=overlay.data[at+3]!/255;
   if(alpha===0)continue;
   pixel.set(base.data.subarray(at,at+4));ink.set(overlay.data.subarray(at,at+4));ink[3]=255;
   blendArtworkPixel(pixel,0,ink,alpha,{mode,space:'encoded',seed:1},x,y);
   img.data.set(pixel,at);
  }
  blendSamples.set(mode,img);
 }
 ctx.putImageData(img,0,0);return sample;
}

function bindSelect(select: HTMLSelectElement) {
  if(select.id==='layerBlendChoice'&&document.body.dataset.appMode==='production'){select.hidden=true;return;}
  if (select.multiple || select.size > 1 || select.dataset.workspaceNative !== undefined) return;
  const trigger = document.createElement('button');
  const list = document.createElement('div');
  const caption = document.createElement('span');
  const listId = 'workspace-choices-' + ++nextList;
  const label = select.getAttribute('aria-label') ??
    [...(select.labels ?? [])].map(item => {
      const labelCopy = item.cloneNode(true) as HTMLLabelElement;
      labelCopy.querySelectorAll('select, input, button, output, [aria-hidden=true]').forEach(child => child.remove());
      return labelCopy.textContent?.trim();
    }).filter(Boolean).join(' ');
  trigger.type = 'button';
  trigger.className = 'workspace-choice';
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-controls', listId);
  trigger.setAttribute('aria-expanded', 'false');
  trigger.append(caption);
  trigger.insertAdjacentHTML('beforeend', icon('down'));
  list.id = listId;
  list.className = 'workspace-options';
  list.setAttribute('role', 'listbox');
  list.setAttribute('popover', 'auto');
  select.after(trigger, list);
  forwardAccess(trigger,select);
  select.classList.add('workspace-choice-source');
  // Existing commands focus the model control. Forward to the visible editor.
  select.focus = options => trigger.focus(options);
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  let active = -1;
  let prefix = '';
  let prefixTimer = 0;
  const options = () => [...select.options];
  const usable = (option: HTMLOptionElement) => !option.disabled && !option.hidden &&
    !option.closest('optgroup[disabled], optgroup[hidden]');
  const opened = () => list.matches(':popover-open');
  const sync = () => {
    const value = select.selectedOptions[0]?.label ?? '選択してください';
    if(caption.textContent!==value)caption.textContent = value;
    trigger.setAttribute('aria-label', label ? label + ' ' + value : value);
    trigger.disabled = select.matches(':disabled');
    trigger.hidden = select.hidden;
    if (opened() && (trigger.disabled || trigger.hidden)) list.hidePopover();
  };
  const highlight = (index: number) => {
    const previous = list.querySelector('.active');
    previous?.classList.remove('active');
    active = index;
    const item = document.getElementById(listId + '-' + index);
    if (!item) {
      trigger.removeAttribute('aria-activedescendant');
      return;
    }
    item.classList.add('active');
    trigger.setAttribute('aria-activedescendant', item.id);
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
  };
  const choose = (index: number) => {
    const option = options()[index];
    if (!option || !usable(option)) return;
    list.hidePopover();
    trigger.focus({preventScroll: true});
    if (index === select.selectedIndex) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event('input', {bubbles: true}));
    select.dispatchEvent(new Event('change', {bubbles: true}));
    sync();
  };
  let renderedOptions='';
  const populate = () => {
    // A validation refresh can set the same attributes between down and up.
    // Keep option nodes alive until the actual list or selection changes.
    const key=select.selectedIndex+'|'+select.innerHTML;
    if(key===renderedOptions&&list.childElementCount)return;
    renderedOptions=key;
    list.replaceChildren(...options().flatMap((option, index) => {
      if (option.hidden || option.closest('optgroup[hidden]')) return [];
      const item = document.createElement('div');
      item.id = listId + '-' + index;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.selected));
      item.setAttribute('aria-disabled', String(!usable(option)));
      if(!usable(option))forwardAccess(item,option);
      item.textContent = option.label;
      if(select.hasAttribute('data-transform-modes')){
        const paths:Record<string,string>={
          affine:'M8 3L28 7 24 21 4 17Z',free:'M4 6L25 2 29 20 8 17Z',projective:'M9 3H23L30 21H2Z M6 11H26',
          skew:'M11 4H30L21 20H2Z',perspective:'M3 3L29 8V16L3 21Z M16 6V18',
          'mesh-grid':'M3 4Q16 11 29 4V20Q16 13 3 20Z M3 12H29 M16 8V16',
          cage:'M3 11L12 2 28 6 30 17 17 22 6 19Z M3 11L17 22 28 6Z',
          mesh:'M3 4H29V20H3Z M3 12Q22 0 29 12 M16 4Q28 9 16 20',
          liquify:'M3 6C31 24 3 0 29 8 M3 11C31 29 3 5 29 13 M3 16C31 34 3 10 29 18'
        };
        const shape=paths[option.value];
        if(shape)item.insertAdjacentHTML('afterbegin','<svg width="32" height="24" viewBox="0 0 32 24" style="vertical-align:middle;margin-right:8px" aria-hidden="true"><path d="'+shape+'" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>');
      }
      if (select.id==='layerBlendChoice'||select.dataset.layerBlendPreview==='true') {
        const mode=LAYER_BLEND_MODES.find(m=>m===option.value);
        if(mode)item.append(blendSample(mode));
      }
      item.onpointerdown = event => { if (event.pointerType === 'mouse') event.preventDefault(); };
      item.onclick = () => choose(index);
      return [item];
    }));
  };
  const position = () => {
    const rect = trigger.getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const right = left + (viewport?.width ?? innerWidth);
    const bottom = top + (viewport?.height ?? innerHeight);
    const below = bottom - rect.bottom - 8;
    const above = rect.top - top - 8;
    const upwards = below < 220 && above > below;
    const width = Math.min(right - left - 16, Math.max(rect.width,(select.id==='layerBlendChoice'||select.dataset.layerBlendPreview==='true')?270:190));
    list.style.width = width + 'px';
    list.style.left = Math.max(left + 8, Math.min(rect.left, right - width - 8)) + 'px';
    list.style.maxHeight = Math.min(480,Math.max(32,(upwards ? above : below)-4)) + 'px';
    list.style.top = (upwards ? Math.max(top + 8, rect.top - list.offsetHeight - 4) : rect.bottom + 4) + 'px';
  };
  const open = () => {
    select.dispatchEvent(new Event('illustro:before-choice-open'));
    sync();
    if (trigger.disabled) return;
    populate();
    list.showPopover({source:trigger});
    position();
    trigger.setAttribute('aria-expanded', 'true');
    const choices = options();
    highlight(choices[select.selectedIndex] && usable(choices[select.selectedIndex]!)
      ? select.selectedIndex : choices.findIndex(usable));
  };
  trigger.onclick = () => opened() ? list.hidePopover() : open();
  list.addEventListener('beforetoggle', event => {
    if ((event as ToggleEvent).newState === 'closed') {
      trigger.setAttribute('aria-expanded', 'false');
      trigger.removeAttribute('aria-activedescendant');
    }
  });
  trigger.addEventListener('focusout', event => {
    if (opened() && event.relatedTarget instanceof Node && !list.contains(event.relatedTarget)) list.hidePopover();
  });
  trigger.onkeydown = event => {
    const choices = options();
    const indices = choices.flatMap((choice, index) => usable(choice) ? [index] : []);
    if (!indices.length) return;
    const key = event.key;
    if (key === "Escape" && opened()) {
      event.stopPropagation();
      event.preventDefault();
      list.hidePopover();
      return;
    }
    if (key === 'Tab') {
      if (opened()) list.hidePopover();
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      if (opened()) choose(active); else open();
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(key)) {
      event.preventDefault();
      const wasOpen = opened();
      if (!wasOpen) open();
      if (!wasOpen && (key === 'ArrowUp' || key === 'ArrowDown')) return;
      const index = indices.indexOf(active);
      const step = key === 'ArrowUp' ? -1 : key === 'PageUp' ? -5 : key === 'PageDown' ? 5 : 1;
      highlight(key === 'Home' ? indices[0]! : key === 'End' ? indices.at(-1)! :
        indices[Math.max(0, Math.min(indices.length - 1, index + step))]!);
      return;
    }
    if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing) {
      prefix += key.toLocaleLowerCase();
      clearTimeout(prefixTimer);
      prefixTimer = window.setTimeout(() => { prefix = ''; }, 650);
      const match = indices.find(index => choices[index]!.label.toLocaleLowerCase().startsWith(prefix));
      if (match !== undefined) {
        event.preventDefault();
        if (!opened()) open();
        highlight(match);
      }
    }
  };
  new MutationObserver(() => {
    sync();
    if (opened()) {
      populate();
      position();
      highlight(select.selectedIndex);
    }
  }).observe(select, {subtree: true, childList: true, characterData: true, attributes: true});
  select.addEventListener('change', sync);
  select.form?.addEventListener('reset', () => queueMicrotask(sync));
  // Existing panels also assign values without dispatching a change event.
  for (const name of ['value', 'selectedIndex'] as const) {
    const property = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, name)!;
    Object.defineProperty(select, name, {
      configurable: true,
      get() { return property.get!.call(this); },
      set(value: string | number) { property.set!.call(this, value); sync(); },
    });
  }
  sync();
}

let nextRange = 0;

function bindRange(range: HTMLInputElement) {
  if (range.dataset.workspaceNative !== undefined) return;
  const parent = range.parentElement;
  if (!parent || parent.querySelectorAll('input[type=range]').length !== 1) return;

  const implicit = parent instanceof HTMLLabelElement;
  const labelText = implicit ? [...parent.childNodes].filter(node => node.nodeType === Node.TEXT_NODE) : [];
  const caption = implicit ? document.createElement('label') : parent.querySelector('label') ?? document.createElement('label');
  const name = (implicit ? labelText.map(node => node.textContent).join('').trim() : caption.textContent?.trim())
    || range.getAttribute('aria-label') || '数値';
  const suffix=numericUnit(name);
  if(!range.dataset.unit&&suffix)range.dataset.unit=suffix;
  caption.textContent = suffix?name.replace('（'+suffix+'）','').replace('('+suffix+')',''):name;
  range.id ||= 'workspace-slider-' + ++nextRange;
  caption.htmlFor = range.id;

  // A label may only label one control. Keep the caption separate from the
  // number field and step buttons even when the original label wrapped the bar.
  let row = parent;
  if (implicit) {
    row = document.createElement('div');
    for (const {name, value} of parent.attributes) row.setAttribute(name, value);
    row.classList.add('workspace-range-from-label');
    labelText.forEach(node => node.remove());
    row.append(...parent.childNodes);
    parent.replaceWith(row);
  }

  const existing = row.querySelector<HTMLInputElement>('input[type=number]');
  const number = existing ?? document.createElement('input');
  if (!existing) {
    number.type = 'number';
    number.setAttribute('aria-label', name + 'の数値');
  }
  if (!number.inputMode) number.inputMode = 'decimal';

  const header = document.createElement('div');
  header.className = 'workspace-range-header';
  const valueField = document.createElement('div');
  valueField.className = 'workspace-range-value';
  valueField.append(number);
  if (range.dataset.unit) {
    const unit = document.createElement('span');
    unit.textContent = range.dataset.unit;
    unit.setAttribute('aria-hidden', 'true');
    valueField.append(unit);
  }
  header.append(caption, valueField);
  row.prepend(header);
  row.classList.add('workspace-range');

  const commitRange = () => {
    range.dispatchEvent(new Event('input', {bubbles: true}));
    range.dispatchEvent(new Event('change', {bubbles: true}));
    sync();
  };
  const steps = [-1, 1].map(direction => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = direction < 0 ? 'workspace-range-minus' : 'workspace-range-plus';
    button.textContent = direction < 0 ? '−' : '+';
    button.setAttribute('aria-label', name + (direction < 0 ? 'を減らす' : 'を増やす'));
    button.onclick = () => {
      if (existing && range.id === 'size') {
        if (!number.value) number.value = range.value;
        const step = +(number.step || range.step || 1);
        const delta = step && step < 1 ? (Number.isInteger(1 / step) ? 1 : step) : step || 1;
        const value = Math.min(number.max ? +number.max : Infinity,
          Math.max(number.min ? +number.min : -Infinity, +number.value + direction * delta));
        number.value = String(Number(value.toFixed(7)));
        number.dispatchEvent(new Event('change', {bubbles: true}));
      } else {
        const step = Number(range.step) || 1;
        range.value = String(Number((range.valueAsNumber + step * direction).toFixed(7)));
        commitRange();
      }
    };
    range.insertAdjacentElement(direction < 0 ? 'beforebegin' : 'afterend', button);
    return button;
  });
  for(const proxy of [number,...steps])forwardAccess(proxy,range);
  const sync = () => {
    const min=Number(range.min||0),max=Number(range.max||100);
    range.style.setProperty('--amount',100*(range.valueAsNumber-min)/(max-min||1)+'%');
    if (!existing) {
      if (number.min !== range.min) number.min = range.min;
      if (number.max !== range.max) number.max = range.max;
      if (number.step !== range.step) number.step = range.step;
      if (document.activeElement !== number) number.value = range.value;
    }
    if (number.disabled !== range.disabled) number.disabled = range.disabled;
    for (const button of steps) if (button.disabled !== range.disabled) button.disabled = range.disabled;
  };
  if (!existing) {
    number.oninput=()=>{
      if(!number.validity.valid||!Number.isFinite(number.valueAsNumber))return;
      range.value=number.value;
      range.dispatchEvent(new Event('input',{bubbles:true}));
    };
    number.onchange = () => {
      if (Number.isFinite(number.valueAsNumber)) {
        range.value = number.value;
        commitRange();
      }
      number.value = range.value;
    };
    number.addEventListener('blur', sync);
  }
  {
    const property = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
    Object.defineProperty(range, 'value', {
      configurable: true,
      get() { return property.get!.call(this); },
      set(value: string) { property.set!.call(this, value); sync(); },
    });
  }
  number.addEventListener('keydown', event => {
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    // Existing numeric editors may already commit, cancel, or show an error.
    event.stopPropagation();
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (event.key === 'Escape' && range.id !== 'size') number.value = range.value;
    number.blur();
  });
  if(document.body.dataset.appMode==='production')bindPrecisionRange(range,number);
  if((range.id==='size'||range.id==='brushOpacity')&&document.body.dataset.appMode==='production'){
    bindDrawingRecall(range,number,caption);
    range.addEventListener('input',sync);
    new MutationObserver(sync).observe(range,{attributes:true,attributeFilter:['min','max','step','disabled','value']});
    sync();
    return;
  }
  let initial='',dragStart='';
  const reset=document.createElement('button');reset.type='button';reset.className='startValue';reset.hidden=true;row.append(reset);
  const reflectStart=()=>{
    const unit=range.dataset.unit??'';
    if(!initial)initial=range.value;
    number.dataset.rangeStart=initial;
    number.title=(range.min||'0')+unit+' 〜 '+(range.max||'100')+unit;
    const label='開始時 '+initial+unit;
    if(reset.textContent!==label||reset.dataset.field!==caption.textContent){
      reset.textContent=label;
      reset.dataset.field=caption.textContent??name;
      reset.dataset.original=initial+unit;
      reset.title=reset.ariaLabel=reset.dataset.field+'を'+label+'に戻す';
    }
    reset.hidden=range.value===initial||!row.matches(':focus-within');
  };
  reset.onclick=()=>{range.value=initial;commitRange();range.focus();reflectStart();};
  row.addEventListener('focusin',reflectStart);
  row.addEventListener('focusout',()=>requestAnimationFrame(()=>{if(!row.matches(':focus-within'))reset.hidden=true;}));
  range.addEventListener('pointerdown',()=>{
    if(!initial)initial=range.value;
    dragStart=range.value;
  },true);
  range.addEventListener('pointermove',e=>{if(dragStart&&e.buttons)row.classList.add('tuning');});
  const end=(cancel:boolean)=>{
    row.classList.remove('tuning');
    if(cancel&&dragStart&&range.id!=='layerOpacity'&&dragStart!==range.value){range.value=dragStart;commitRange();}
    dragStart='';
  };
  range.addEventListener('pointercancel',()=>end(true));
  range.addEventListener('pointerup',()=>{end(false);reflectStart();});
  range.addEventListener('lostpointercapture',()=>end(false));
  range.addEventListener('input',()=>{sync();if(!dragStart)reflectStart();});
  range.addEventListener('change',reflectStart);
  range.addEventListener('studio-reset-values',()=>{initial='';delete number.dataset.rangeStart;reset.hidden=true;});
  new MutationObserver(sync).observe(range, {attributes: true, attributeFilter: ['min', 'max', 'step', 'disabled', 'value']});
  sync();
}

export function installWorkspaceControls() {
  installSettingBindings();
  installOperationIcons();
  window.addEventListener('resize', () =>
    document.querySelector<HTMLElement>('.workspace-options:popover-open')?.hidePopover());
  const bound = new WeakSet<Element>();
  const selector = 'select,input[type=range]';
  const visit = (element: Element) => {
    if (bound.has(element)) return;
    bound.add(element);
    if (element instanceof HTMLSelectElement) bindSelect(element);
    else if (element instanceof HTMLInputElement) bindRange(element);
  };
  document.querySelectorAll(selector).forEach(visit);
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (!(node instanceof Element)) continue;
      if (node.matches(selector)) visit(node);
      node.querySelectorAll(selector).forEach(visit);
    }
  }).observe(document.body, {childList: true, subtree: true});
}
