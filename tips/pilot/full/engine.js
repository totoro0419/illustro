// Build against the same modules as the editor, without its UI or document.
import {applyRasterEffects as tipFX} from '../studio/apps/editor/src/effects/rasterFilters'
import {newEffect as tipStep} from '../studio/apps/editor/src/effects/rasterSettings'
import {paintWet as tipWet,defaultWet as tipWetDefaults} from '../studio/apps/editor/src/wet/paint'
import {blendArtworkPixel as mixTip} from '../studio/packages/brush-rt/src/layer-blending.mjs'
Object.assign(window,{tipFX,tipStep,tipWet,tipWetDefaults,mixTip})
