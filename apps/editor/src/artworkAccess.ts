import type {BrushSurface} from './brushSurface';
import type {EditorController} from './controller';

/** Read through the getters after an await. run owns the input barrier,
 * persistence handoff and projection refresh for document transactions. */
export interface ArtworkAccess {
  readonly controller:EditorController;
  readonly drawing:BrushSurface|null;
  /** For cancellable reads that never mutate the document or the viewport. */
  canRead?:()=>boolean;
  run:(action:(drawing:BrushSurface)=>Promise<'edit'|'read'|'style'|'guides'>)=>Promise<void>;
}
