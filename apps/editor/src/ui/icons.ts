/**
 * Illustro M07 Aurora pictograms.
 *
 * All shapes are ORIGINAL vector drawings with a 24×24 viewBox and a shared
 * optical family. No glyph/emoji font, CDN, cloned icon package or assets.
 * Icons have no text semantics: the parent button carries the accessible name.
 * Geometry: 1.8 visual stroke, rounded joins/caps, 2+ units of breathing room.
 */
const gear=Array.from({length:8},(_,i)=>[[-22.5,7.4],[-13,7.4],[-9,9.8],[9,9.8],[13,7.4]].map(([angle,r])=>{
  const a=(i*45+angle!)*Math.PI/180;
  return [12+r!*Math.cos(a),12+r!*Math.sin(a)].map(x=>x.toFixed(3)).join(',');
}).join(' ')).join(' ');
const motifs={
  pick:'<path d="M2 8l9-5 9 5-9 5zM2 12l7 4M2 16l7 4M13 13l8 3-4 1-1 4z"/>',
  ruler:'<path d="M3 16 16 3l5 5L8 21zM6 13l2 2m1-5 3 3m0-6 2 2m1-5 3 3"/>',
  presets:'<path d="M3 9Q9 3 14 6T21 5" /><path fill="currentColor" stroke="none" d="M1.5 20Q6 9 14 13T22.5 11Q21 21 13 17T1.5 20"/>',
  star:'<path d="m12 2 3 6.4 7 1-5 5 1.2 7L12 18l-6.2 3.4L7 14.4l-5-5 7-1Z"/>',
  tune:'<path d="M3 5h4m4 0h10M3 12h11m4 0h3M3 19h6m4 0h8"/><circle cx="9" cy="5" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="11" cy="19" r="2"/>',
  expand:'<path d="M9 5l7 7-7 7"/>',
  brush:'<path d="M8.8 12.6 17.9 3.3a2 2 0 0 1 2.9 2.8l-9.3 9.2M11.6 9.8l2.7 2.7"/><path d="M8.8 12.6c-2.3 0-3.5 1.9-3.7 4.1-.1 1.4-.9 2.7-2.3 3.8 4.1.4 8.5-1 8.7-5.2z" fill="currentColor" fill-opacity=".42"/>',
  eraser:'<path d="m4.8 14.4 8.7-9.2a2 2 0 0 1 2.9 0l3.4 3.4a2 2 0 0 1 0 2.8l-8 8.2H8.1z"/><path d="m9.3 9.6 6.6 6.6M11.8 19.6h8.1"/>',
  softBlur:'<g fill="currentColor" stroke="none"><circle cx="12" cy="12" r="10" opacity=".15"/><circle cx="12" cy="12" r="7" opacity=".35"/><circle cx="12" cy="12" r="4"/></g>',
  fingerDrag:'<path d="M2 6h3M1 10h4"/><path d="M8 13V5a2 2 0 0 1 4 0v6-2l6 1q3 .5 2 5l-2 6H9l-6-7q-1-3 2-3l3 2Z"/>',
  repairInk:'<path d="M4 14L14 4a4.24 4.24 0 0 1 6 6L10 20a4.24 4.24 0 0 1-6-6ZM9 12l3-3 3 3-3 3z"/>',
  smudge:'<circle cx="8" cy="12" r="6" fill="currentColor" fill-opacity=".25"/><circle cx="16" cy="12" r="6" fill="currentColor" fill-opacity=".5"/>',
  inspect:'<path d="M3 9V3h6M15 3h6v6M3 15v6h6M12 12l9 4-4 1-1 4z"/>',
  automation:'<path d="M3 6h13M3 12h8M3 18h8M15 10v10l7-5z"/>',
  assets:'<path d="M3 10l9 4 9-4v9l-9 3-9-3zM3 10l4-6 5 3 5-3 4 6M12 14v8"/>',
  gradient:'<rect x="2" y="6" width="20" height="12" rx="1"/><path d="M4 8v8m3-8v8" stroke-width="3"/><path d="M10 8v8m3-8v8" opacity=".6"/><path d="M16 8v8m3-8v8" opacity=".25"/>',
  duplicate:'<path d="M5 16H3V3h13v2M8 8h13v13H8zM11 14.5h7M14.5 11v7"/>',
  alphaLock:'<path d="M3 4h17v16H3zM3 4h5v5H3zm5 5h5v5H8zm-5 5h5v5H3z" fill="currentColor" fill-rule="evenodd" fill-opacity=".3"/><path d="M13 14v-3a3 3 0 0 1 6 0v3m-8 0h10v7H11z"/>',
  eyedropper:'<path d="M15.8 8.6a3.2 3.2 0 1 1 2.5 2.5l-9.4 9.4-4.8.9 1-4.8 9.4-9.4"/><path d="m12.1 9.6 3.4 3.3"/>',
  smartFill:'<path d="m4 12.9 8.3-8.3 7.1 7.1-8 8a2 2 0 0 1-2.8 0L4 15.7a2 2 0 0 1 0-2.8z"/><path d="M4 13.9h15"/><path d="M19.7 16.3c1 1.3 1.7 2.3 1.7 3.1a1.7 1.7 0 0 1-3.4 0c0-.8.7-1.8 1.7-3.1z"/>',
  selection:'<rect x="3" y="5" width="18" height="14" rx="1" stroke-dasharray="3 2"/>',
  selectRectangle:'<rect x="4" y="5" width="16" height="14" rx="1.5" stroke-dasharray="3 2"/>',
  selectEllipse:'<ellipse cx="12" cy="12" rx="8.2" ry="7" stroke-dasharray="3 2"/>',
  selectLasso:'<path d="M8 17c-6-1.2-6.6-7.8-.8-10.3 4.6-2 12.7-.2 13.1 3.8.3 3.7-3.2 5.8-7.6 5.8-2.7 0-5.4-1-5 1.7.3 2 2.8 2.5 4.7 1.4"/>',
  selectMagnetic:'<path d="M5 6v7a7 7 0 0 0 14 0V6h-4v7a3 3 0 0 1-6 0V6zM5 9h4m6 0h4"/>',
  selectPolygon:'<path d="m4 8 9-5 7 6-3 11H6z" stroke-dasharray="3 2"/>',
  transform:'<path d="M5 7v10m14-10v10M7 5h10M7 19h10M3 3h4v4H3zM17 3h4v4h-4zM3 17h4v4H3zM17 17h4v4h-4z"/>',
  move:'<path d="M12 2.5v19M2.5 12h19"/><path d="m8.8 5.7 3.2-3.2 3.2 3.2M8.8 18.3l3.2 3.2 3.2-3.2M5.7 8.8 2.5 12l3.2 3.2m12.6-6.4 3.2 3.2-3.2 3.2"/>',
  all:'<rect x="3.5" y="3.5" width="7.2" height="7.2" rx="1.4"/><rect x="13.3" y="3.5" width="7.2" height="7.2" rx="1.4"/><rect x="3.5" y="13.3" width="7.2" height="7.2" rx="1.4"/><rect x="13.3" y="13.3" width="7.2" height="7.2" rx="1.4"/>',
  home:'<path d="M3.4 10.6 12 3.5l8.6 7.1"/><path d="M5.7 9.9v9.7a1 1 0 0 0 1 1h10.6a1 1 0 0 0 1-1V9.9"/><path d="M9.5 20.6v-7h5v7"/>',
  save:'<path d="M14 3H5v18h14V8l-5-5v5h5M12 10v7m-3-3 3 3 3-3"/>',
  workspace:'<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M9.5 4.5v15M3 9h6.5M13 8.5h4.6M13 12h4.6M13 15.5h3"/>',
  layers:'<path d="m12 2.8 9 5.4-9 5.4-9-5.4z"/><path d="m3.3 12.3 8.7 5.1 8.7-5.1M3.3 16.4 12 21.5l8.7-5.1"/>',
  undo:'<path d="m9 5.8-5.5 5.4 5.5 5.4"/><path d="M3.5 11.2H14c4 0 6.5 2 6.5 5 0 2.6-2.3 4.3-5.4 4.3h-2.4"/>',
  redo:'<path d="m15 5.8 5.5 5.4-5.5 5.4"/><path d="M20.5 11.2H10c-4 0-6.5 2-6.5 5 0 2.6 2.3 4.3 5.4 4.3h2.4"/>',
  flipH:'<path d="M12 2.7v18.6" stroke-dasharray="2.4 2.4"/><path d="M9.4 5.2 3.2 12l6.2 6.8zM14.6 5.2l6.2 6.8-6.2 6.8z"/>',
  flipV:'<path d="M2.7 12h18.6" stroke-dasharray="2.4 2.4"/><path d="M5.2 9.4 12 3.2l6.8 6.2zM5.2 14.6l6.8 6.2 6.8-6.2z"/>',
  eye:'<path d="M2.5 12s3.5-5.4 9.5-5.4 9.5 5.4 9.5 5.4-3.5 5.4-9.5 5.4-9.5-5.4-9.5-5.4Z"/><circle cx="12" cy="12" r="2.4"/>',
  eyeOff:'<path d="m3 4 18 16M7 8a10 10 0 0 0-4.5 4s3.5 5.4 9.5 5.4c1.6 0 3-.3 4.2-.9M10 6.8c.7-.1 1.3-.2 2-.2 6 0 9.5 5.4 9.5 5.4a14 14 0 0 1-2.4 2.6"/>',
  grip:'<path d="M9 6h.1M15 6h.1M9 12h.1M15 12h.1M9 18h.1M15 18h.1" stroke-width="3"/>',
  lock:'<rect x="6" y="10" width="12" height="10" rx="2"/><path d="M9 10V7a3 3 0 1 1 6 0v3"/>',
  trash:'<path d="M5 6h14M9 6V4h6v2M7 6l1 14h8l1-14M10 10v6m4-6v6"/>',
  plus:'<path d="M12 4.5v15M4.5 12h15"/>',
  open:'<path d="M3.5 8V5.5a2 2 0 0 1 2-2H10l2 2h6.5a2 2 0 0 1 2 2V9"/><path d="M4.5 10h15.6a1.3 1.3 0 0 1 1.3 1.6l-2 8a1.4 1.4 0 0 1-1.4 1H4.6a1.4 1.4 0 0 1-1.4-1.1l-1-7.8A1.4 1.4 0 0 1 3.6 10z"/>',
  recover:'<path d="M3 12v8h18v-8M12 15V3m-5 5 5-5 5 5"/>',
  export:'<path d="M12 3v12M8 11l4 4 4-4"/><path d="M4.5 16.7v2.2c0 .9.7 1.6 1.6 1.6h11.8c.9 0 1.6-.7 1.6-1.6v-2.2"/>',
  copy:'<rect x="8" y="7" width="12.5" height="13.5" rx="1.8"/><path d="M16.8 7V5.4a2 2 0 0 0-2-2H5.5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2H8"/>',
  close:'<path d="M5 5 19 19M19 5 5 19"/>',
  back:'<path d="m13.9 5-7 7 7 7M7 12h12"/>',
  down:'<path d="m5 9 7 7 7-7"/>',
  more:'<circle cx="5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  color:'<path d="M12 3a9 9 0 0 0 0 18h1.3a2 2 0 0 0 1.6-3.3 2 2 0 0 1 1.6-3.3h1.3a3.3 3.3 0 0 0 3.2-3.4A8.7 8.7 0 0 0 12 3z"/><circle cx="7.1" cy="11.4" r="1" fill="currentColor"/><circle cx="9" cy="6.8" r="1" fill="currentColor"/><circle cx="15.1" cy="7.1" r="1" fill="currentColor"/>',
  shape:'<path d="M2 19l6-13 6 13ZM13 5h9m-4.5 0v14"/>',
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
  clip:'<path d="M5 4v7q0 4 4 4h10m-4-4 4 4-4 4M4 21h16"/>',
  mask:'<rect x="3.5" y="4.5" width="17" height="15" rx="1"/><circle cx="12" cy="12" r="4.2" fill="currentColor" stroke="none"/>',
  group:'<path d="M3 7V5h7l2 2h9v13H3z"/><path d="M7 12h10m-10 4h7"/>',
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
  return '<svg class="ui-icon" viewBox="0 0 24 24" width="24" height="24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">'+motifs[name]+'</svg>';
}
/** Fail deliberately when an identifier lacks iconography; no silent Unicode fallback. */
export const ICON_NAMES=Object.freeze(Object.keys(motifs)) as readonly IconName[];
