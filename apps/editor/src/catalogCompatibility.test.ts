import {expect,it} from 'vitest';
import {referenceBrushes} from '@illustro/brush-rt';
import {LAYER_BLEND_MODES} from '@illustro/core';
import {standardBrushes} from './brushStarterPresets';
import {wetPresets} from './wet/presets';
import {rasterEffects} from './effects/rasterSettings';

it('retains built-in IDs and positional recipe fields used by saved works',()=>{
  const brushes=[...standardBrushes(referenceBrushes),...wetPresets].map(b=>b.id);
  const effects=Object.entries(rasterEffects);
  expect(new Set(effects.map(([,e])=>e.id)).size).toBe(46);
  expect(effects.flatMap(([,e])=>[...e.parameters])).toHaveLength(190);
  // Review changes in the diff against old works before updating this snapshot.
  expect({
    brushes,blends:LAYER_BLEND_MODES,
    fields:effects.map(([key,e])=>[key,e.id,...e.parameters.map(p=>p.label)].join('/')),
  }).toMatchSnapshot();
});
