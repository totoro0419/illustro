export function isTextEditingTarget(target:EventTarget|null){
  if(!(target instanceof HTMLElement))return false;
  if(target.closest('[role=combobox],[role=textbox],dialog[open]')||target.isContentEditable||
     target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement)return true;
  return target instanceof HTMLInputElement&&!['button','checkbox','radio','range','submit','reset'].includes(target.type);
}
