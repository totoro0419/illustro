// A text-only label can change without replacing a DOM child. In a large
// workspace child-list mutations may invalidate ancestor :has() selectors.
// Observers of these live regions listen for characterData as well.
export function liveText(node:Node,value:string){
  const text=node.firstChild;
  if(text?.nodeType===3&&!text.nextSibling){
    if(text.nodeValue!==value)text.nodeValue=value;
  }else if(node.textContent!==value)node.textContent=value;
}
