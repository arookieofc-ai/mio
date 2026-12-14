import type { ClosedEditorTabSnapshot, OpenFile } from '../types/open-file'

export function closedEditorFileSnapshot(
  closedFile: OpenFile,
  position: ClosedEditorTabSnapshot['position']
): ClosedEditorTabSnapshot {
  const { id, isDirty: _dirty, mirroredFromRuntimeSession: _mirrored, ...snap } = closedFile
  return { ...snap, reopenId: id, ...(position ? { position } : {}) }
}
