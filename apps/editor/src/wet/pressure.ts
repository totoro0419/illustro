import type {WetSettings} from './paint';

/** Contact diameter in document pixels, before water spread. Pressure has
 * already passed through the device curve. Only the width channel is shaped
 * here, so that water, colour pickup and pigment retain their own response. */
export function wetWidth(settings:WetSettings,pressure:number):number{
  const {mode,size,fibres=0,flat=0}=settings;
  const p=Number.isFinite(pressure)?Math.max(0,Math.min(1,pressure)):1;
  let min:number,shape:number;
  switch(mode){
    case 'water': min=.12+.05*flat;shape=.85;break;
    case 'oil': min=Math.max(.07,.16+.08*flat-.28*Math.max(0,fibres-.56));shape=.9;break;
    case 'pastel': min=.14+.07*flat;shape=.7;break;
    case 'smudge': min=.2;shape=.65;break;
    case 'blur': min=.28-.2*fibres;shape=.6;break;
    case 'mix': min=.17;shape=.76;break;
    // Repair tools keep their former sampling footprint.
    default: return size*(.4+.6*p);
  }
  // A blend of linear and smoothstep. It retains a nonzero slope at both
  // ends, a fine low-pressure range and a broad stroke around 80% pressure.
  const response=p+shape*p*(1-p)*(2*p-1);
  return size*(min+(1-min)*response);
}
