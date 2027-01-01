/**
 * Layer IDs are unique. A single move shifts every other item in its
 * changed interval by one. Check the entire interval before taking the
 * shortcut, since Undo and batch commands may move several rows together.
 * The DOM displays the stack in reverse.
 */
export function singleRowMove(before:readonly string[],after:readonly string[]){
  if(before.length!==after.length)return null;
  let first=0,last=before.length-1;
  while(first<=last&&before[first]===after[first])first++;
  if(first>=last)return null;
  while(before[last]===after[last])last--;
  const forward=before[first]===after[last];
  if(!forward&&before[last]!==after[first])return null;
  for(let i=first;i<last;i++){
    if(forward?before[i+1]!==after[i]:before[i]!==after[i+1])return null;
  }
  const end=before.length-1;
  return forward?{from:end-first,to:end-last}:{from:end-last,to:end-first};
}
