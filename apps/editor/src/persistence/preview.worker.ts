// This worker is created lazily, separately from the serial autosave queue.
// The storage adapter is the same one used for the editor and legacy files.
import {installPreviewRenderer} from './persistence.worker';
import {rebuildPreview} from './rebuildPreview';
installPreviewRenderer(rebuildPreview);
