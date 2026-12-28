/**
 * Illustro studio pictograms.
 *
 * All shapes are ORIGINAL vector drawings with a 24×24 viewBox and a shared
 * optical family. No glyph/emoji font, CDN, cloned icon package or assets.
 * Icons have no text semantics: the parent button carries the accessible name.
 * Geometry: 24 units, 1.75 stroke, rounded joins/caps. Diagonals and circles
 * extend slightly farther than square objects. Fill denotes material or ink.
 */
const gear=Array.from({length:8},(_,i)=>[[-22.5,7.4],[-13,7.4],[-9,9.8],[9,9.8],[13,7.4]].map(([angle,r])=>{
  const a=(i*45+angle!)*Math.PI/180;
  return [12+r!*Math.cos(a),12+r!*Math.sin(a)].map(x=>x.toFixed(3)).join(',');
}).join(' ')).join(' ');
const motifs={
  pick:'<path d="m11.5 3 9 4.6-9 4.6-9-4.6Z" fill="currentColor" fill-opacity=".25"/><path d="M2.8 12.1 9 15.3M2.8 16.5 9 19.7"/><path d="m13 13 9.1 3-4.3 1.4-1.5 4.4Z" fill="currentColor" stroke-width="1.5"/>',
  ruler:'<path d="M2 15.6 15.6 2 22 8.4 8.4 22z" fill="currentColor" fill-opacity=".09"/><path d="m5.4 12.2 2.9 2.9M8.8 8.8l1.6 1.6m1.8-5 2.9 2.9"/>',
  presets:'<path d="M2 9C8 0 15 10 22 3"/><path fill="currentColor" stroke="none" d="M1.1 21.8C7.5 4 13.5 19.7 22.9 9.1 18.2 26.1 10.5 11.1 1.1 21.8Z"/>',
  star:'<path d="m12 2.3 3.1 6.2 6.9 1-5 4.9 1.2 6.9-6.2-3.2-6.2 3.2L7 14.4 2 9.5l6.9-1Z"/>',
  tune:'<path d="M3 5h4m4 0h10M3 12h11m4 0h3M3 19h6m4 0h8"/><circle cx="9" cy="5" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="11" cy="19" r="2"/>',
  expand:'<path d="M9 5l7 7-7 7"/>',
  brush:'<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M1.8 22.2 5 10l9-4 4 4-4 9zM4.4 20.6l6.2-6.2a2.1 2.1 0 1 0-1-1l-6.2 6.2zM15 4.8 18 1.8q1.1-1.1 2.2 0l2 2q1 1 0 2L19 9z"/>',
  editStroke:'<path d="M3 14Q8 2 12 11t9-1"/><path d="M3 20h18" stroke-dasharray="2 3"/><circle cx="12" cy="11" r="2.3" fill="currentColor"/>',
  eraser:'<path d="m3.2 13.8 10-10a1.6 1.6 0 0 1 2.2 0l5 5a1.6 1.6 0 0 1 0 2.2l-9 9H7.2l-4-4a1.6 1.6 0 0 1 0-2.2ZM7 10l7.2 7.2M11 20h10"/><path d="m7 10 6-6 1.6-.6L21 10l-6.9 7.2Z" fill="currentColor" fill-opacity=".22" stroke="none"/>',
  softBlur:'<path d="M12 2.2c-1.8 3.4-7.3 8.1-7.3 12a7.3 7.3 0 0 0 14.6 0c0-3.9-5.5-8.6-7.3-12Z"/><path d="M5 14c4 2.8 10-2.8 14 0a7 7 0 0 1-14 0" fill="currentColor" fill-opacity=".28" stroke="none"/><path d="M15.9 14.6q-.5 2.8-3.9 3.5"/>',
  fingerDrag:'<path d="M2 5.5h3.5M1.5 9h3M8.3 14V5a2 2 0 0 1 4 0v5l6.1 1.3q2.9.8 2 4.6L19 21H9.5L4 14.8q-1.8-2.6 1.1-3.2Z"/>',
  repairInk:'<path d="M4.5 13.2 13.2 4.5a4.45 4.45 0 0 1 6.3 6.3l-8.7 8.7a4.45 4.45 0 0 1-6.3-6.3Z"/><path d="m8.7 12 3.3-3.3 3.3 3.3-3.3 3.3Z" fill="currentColor" stroke="none"/><path d="M7.5 16.5h.1M16.5 7.5h.1"/>',
  smudge:'<circle cx="8.7" cy="12" r="6.4"/><circle cx="15.3" cy="12" r="6.4" fill="currentColor" fill-opacity=".16"/><path d="M12 6.5q6 5.5 0 11-6-5.5 0-11" fill="currentColor"/>',
  inspect:'<path d="M3 9V3h6M15 3h6v6M3 15v6h6M12 12l9 4-4 1-1 4z"/>',
  automation:'<path d="M3 6h13M3 12h8M3 18h8M15 10v10l7-5z"/>',
  assets:'<path d="M3 10l9 4 9-4v9l-9 3-9-3zM3 10l4-6 5 3 5-3 4 6M12 14v8"/>',
  gradient:'<rect x="2" y="6" width="20" height="12" rx="1"/><path d="M4 8v8m3-8v8" stroke-width="3"/><path d="M10 8v8m3-8v8" opacity=".6"/><path d="M16 8v8m3-8v8" opacity=".25"/>',
  duplicate:'<path d="M5 16H3V3h13v2M8 8h13v13H8zM11 14.5h7M14.5 11v7"/>',
  alphaLock:'<path d="M3 4h17v16H3zM3 4h5v5H3zm5 5h5v5H8zm-5 5h5v5H3z" fill="currentColor" fill-rule="evenodd" fill-opacity=".3"/><path d="M13 14v-3a3 3 0 0 1 6 0v3m-8 0h10v7H11z"/>',
  eyedropper:'<path d="m12.6 7.5 3.6-3.6a2.8 2.8 0 0 1 4 4l-3.6 3.6z" fill="currentColor"/><path d="m10.8 5.7 7.5 7.5M12.9 8 4.4 16.5l-1.1 4.2 4.2-1.1 8.5-8.5"/>',
  smartFill:'<path d="M2.2 12 11 3.2l8 8-8.1 8.1a1.3 1.3 0 0 1-1.8 0zM6 2l6 7"/><path d="M2 12h16l-8 8zM20.2 13.5c-.5 1.5-2.6 4.2-2.6 5.6a2.6 2.6 0 1 0 5.2 0c0-1.4-2-4.1-2.6-5.6Z" fill="currentColor" stroke="none"/>',
  selection:'<path d="M3 7V3.5h3.5m3.5 0h4m3.5 0H21V7M3 10.5V14m0 3.5V21h3.5m3.5 0h1M21 10.5v1"/><path d="m11.5 11.5 11 3.9-5.1 1.7-1.9 5.2Z" stroke="none" fill="currentColor"/>',
  selectRectangle:'<path d="M3 8V5h3m4 0h4m4 0h3v3m0 4v.1M21 16v3h-3m-4 0h-4m-4 0H3v-3m0-4v-.1"/>',
  selectEllipse:'<ellipse cx="12" cy="12" rx="8.2" ry="7" stroke-dasharray="3 2"/>',
  selectLasso:'<path d="M8 17c-6-1.2-6.6-7.8-.8-10.3 4.6-2 12.7-.2 13.1 3.8.3 3.7-3.2 5.8-7.6 5.8-2.7 0-5.4-1-5 1.7.3 2 2.8 2.5 4.7 1.4"/>',
  selectMagnetic:'<path d="M5 6v7a7 7 0 0 0 14 0V6h-4v7a3 3 0 0 1-6 0V6zM5 9h4m6 0h4"/>',
  correctShape:'<path d="M3 10C5 1 10 15 14 6Q17 1 21 6M5 20l14-7"/><circle cx="4" cy="20" r="1.4"/><circle cx="20" cy="13" r="1.4"/>',
  selectPolygon:'<path d="m4 8 9-5 7 6-3 11H6z" stroke-dasharray="3 2"/>',
  transform:'<path d="M5 7v10m2 2h10M9 5h10v10M19 5 10 14M13 5h6v6"/><g fill="currentColor" stroke="none"><rect x="2.7" y="2.7" width="4.6" height="4.6" rx=".7"/><rect x="2.7" y="16.7" width="4.6" height="4.6" rx=".7"/><rect x="16.7" y="16.7" width="4.6" height="4.6" rx=".7"/></g>',
  move:'<path d="M12 2.5v19M2.5 12h19"/><path d="m8.8 5.7 3.2-3.2 3.2 3.2M8.8 18.3l3.2 3.2 3.2-3.2M5.7 8.8 2.5 12l3.2 3.2m12.6-6.4 3.2 3.2-3.2 3.2"/>',
  all:'<rect x="3.5" y="3.5" width="7.2" height="7.2" rx="1.4"/><rect x="13.3" y="3.5" width="7.2" height="7.2" rx="1.4"/><rect x="3.5" y="13.3" width="7.2" height="7.2" rx="1.4"/><rect x="13.3" y="13.3" width="7.2" height="7.2" rx="1.4"/>',
  home:'<path d="M2.6 11.1 12 3l9.4 8.1M5 10v10h5v-6h4v6h5V10"/>',
  save:'<path d="M3 15v4q0 2 2 2h14q2 0 2-2v-4M12 2v13M6.5 9.5 12 15l5.5-5.5"/>',
  workspace:'<rect x="2.8" y="4" width="18.4" height="16" rx="2"/><path d="M14 4v16h5q2 0 2-2V6q0-2-2-2Z" fill="currentColor" fill-opacity=".26"/>',
  layers:'<path d="m12 2.6 10 5.1-10 5.1L2 7.7Z" fill="currentColor" fill-opacity=".26"/><path d="m2.5 12.2 9.5 4.9 9.5-4.9M2.5 16.6l9.5 4.9 9.5-4.9"/>',
  undo:'<path d="M9 4.8 2.8 11 9 17.2M3 11h11q6.9 0 6.9 5.9 0 1.6-1 3.1"/>',
  redo:'<path d="m15 4.8 6.2 6.2-6.2 6.2M21 11H10q-6.9 0-6.9 5.9 0 1.6 1 3.1"/>',
  flipH:'<path d="M12 3v18" stroke-dasharray="2.4 2.8"/><path d="M8.6 5.5 2.4 18.5h6.2Z"/><path d="m15.4 5.5 6.2 13h-6.2Z" fill="currentColor" fill-opacity=".6"/>',
  flipV:'<path d="M3 12h18" stroke-dasharray="2.4 2.8"/><path d="M5.5 8.6 18.5 2.4v6.2Z"/><path d="m5.5 15.4 13 6.2v-6.2Z" fill="currentColor" fill-opacity=".6"/>',
  eye:'<path d="M2.1 12C5.5 4.5 17 2.3 21.9 12 17 21.7 5.5 19.5 2.1 12Z"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  eyeOff:'<path d="m3 4 18 16M7 8a10 10 0 0 0-4.5 4s3.5 5.4 9.5 5.4c1.6 0 3-.3 4.2-.9M10 6.8c.7-.1 1.3-.2 2-.2 6 0 9.5 5.4 9.5 5.4a14 14 0 0 1-2.4 2.6"/>',
  grip:'<path d="M9 6h.1M15 6h.1M9 12h.1M15 12h.1M9 18h.1M15 18h.1" stroke-width="2.6"/>',
  lock:'<rect x="6" y="10" width="12" height="10" rx="2"/><path d="M9 10V7a3 3 0 1 1 6 0v3"/>',
  trash:'<path d="M5 6h14M9 6V4h6v2M7 6l1 14h8l1-14M10 10v6m4-6v6"/>',
  plus:'<path d="M12 4.5v15M4.5 12h15"/>',
  open:'<path d="M3.5 8V5.5a2 2 0 0 1 2-2H10l2 2h6.5a2 2 0 0 1 2 2V9"/><path d="M4.5 10h15.6a1.3 1.3 0 0 1 1.3 1.6l-2 8a1.4 1.4 0 0 1-1.4 1H4.6a1.4 1.4 0 0 1-1.4-1.1l-1-7.8A1.4 1.4 0 0 1 3.6 10z"/>',
  recover:'<path d="M3 12v8h18v-8M12 15V3m-5 5 5-5 5 5"/>',
  export:'<path d="M12 16V3M7 8l5-5 5 5"/><path d="M4.5 16.7v2.2c0 .9.7 1.6 1.6 1.6h11.8c.9 0 1.6-.7 1.6-1.6v-2.2"/>',
  copy:'<rect x="8" y="7" width="12.5" height="13.5" rx="1.8"/><path d="M16.8 7V5.4a2 2 0 0 0-2-2H5.5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2H8"/>',
  close:'<path d="M5 5 19 19M19 5 5 19"/>',
  back:'<path d="m13.9 5-7 7 7 7M7 12h12"/>',
  down:'<path d="m5 9 7 7 7-7"/>',
  more:'<circle cx="5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  color:'<path d="M12 3a9 9 0 0 0 0 18h1.3a2 2 0 0 0 1.6-3.3 2 2 0 0 1 1.6-3.3h1.3a3.3 3.3 0 0 0 3.2-3.4A8.7 8.7 0 0 0 12 3z"/><circle cx="7.1" cy="11.4" r="1" fill="currentColor"/><circle cx="9" cy="6.8" r="1" fill="currentColor"/><circle cx="15.1" cy="7.1" r="1" fill="currentColor"/>',
  shape:'<path d="M8 7V4h13v3M14.5 4v14M11.4 18h6.2"/><path d="m2 20 4.6-10 4.6 10Z" fill="currentColor" fill-opacity=".3"/>',
  guide:'<path d="M4 4h16v16H4zM9 4v16M14 4v16M4 9h16M4 14h16" stroke-width="1.4"/><path d="M4 4h16v16H4z" stroke-width="1.8"/>',
  effects:'<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor"/>',
  reference:'<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="8.8" cy="9" r="1.5"/><path d="m4 17 5.2-5.1 3.1 3.2 3.2-4.1 4.8 5.7"/>',
  history:'<path d="M4.5 9a8.2 8.2 0 1 1 .6 7"/><path d="M4.5 3.5V9h5.5M12.5 7.5v5.1l3 1.8"/>',
  document:'<path d="M6 2.8h8.1l4.2 4.3v13.2a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3.8a1 1 0 0 1 1-1z"/><path d="M14.1 2.8v4.5h4.2M8.6 12h6.9M8.6 16h6.9"/>',
  settings:'<polygon points="'+gear+'"/><circle cx="12" cy="12" r="3.1"/>',
  zoom:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5.1 5.1M7.9 10.5h5.2"/>',
  merge:'<path d="m3 5 9 5 9-5M3 10l9 5 9-5M12 15v6m-3-3 3 3 3-3"/>',
  moveUp:'<path d="M12 20V5m-6 6 6-6 6 6"/>',
  moveDown:'<path d="M12 4v15m-6-6 6 6 6-6"/>',
  unlock:'<rect x="6" y="10" width="12" height="10" rx="2"/><path d="M9 10V7a3 3 0 0 1 6 0"/>',
  clip:'<path d="M5 3.5v5q0 4 4 4h10m-4-4 4 4-4 4M4 20h16"/>',
  mask:'<rect x="3.5" y="4.5" width="17" height="15" rx="1"/><circle cx="12" cy="12" r="4.2" fill="currentColor" stroke="none"/>',
  group:'<path d="M3 7V5h7l2 2h9v13H3z"/><path d="M12 10v7m-3-3 3 3 3-3"/>',
  cut:'<circle cx="6.5" cy="6.5" r="3"/><circle cx="6.5" cy="17.5" r="3"/><path d="m9 8 12 12M9 16 21 4"/>',
  paste:'<path d="M9 5H5v16h14V5h-4"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M8 12h8m-8 4h6"/>',
  check:'<path d="m4.5 12 5 5 10-10"/>',
  minus:'<path d="M4.5 12h15"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  rename:'<path d="M4 5h9M4 19h9M9 5v14m6-4 5-5 2 2-5 5-3 1z"/>',
  rotate:'<path d="M5 8a8 8 0 1 1-1 7M5 3v5h5"/><path d="M11 9h5v5h-5z"/>',
  invert:'<rect x="3.5" y="3.5" width="17" height="17" rx="1" stroke-dasharray="2 2"/><path d="M5 5h14L5 19z" fill="currentColor" stroke="none"/>',
  compare:'<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M12 5v14M7 9l2 3-2 3m10-6-2 3 2 3"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 10.5v6M12 7.4h.01" stroke-width="2.4"/>',
} as const;
export type IconName=keyof typeof motifs;
/** One semantic motif for each command. Never parse remote inputs as SVG. */
export function icon(name:IconName):string{
  return '<svg class="ui-icon" viewBox="0 0 24 24" width="24" height="24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">'+motifs[name]+'</svg>';
}
/** Fail deliberately when an identifier lacks iconography; no silent Unicode fallback. */
export const ICON_NAMES=Object.freeze(Object.keys(motifs)) as readonly IconName[];
