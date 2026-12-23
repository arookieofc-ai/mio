import type { GitDiffResult } from '../../../../shared/git/diff/git-diff-compare-types'
import { getLargeDiffRenderLimit } from '../../../../shared/source-control/diff/large-diff-render-limit'
import {
  IMAGE_AND_PDF_PREVIEW_MIME_TYPES,
  filePreviewExtension
} from '../../../../shared/file-preview/file-preview-kind'

export function buildDiffResult(
  originalContent: string,
  modifiedContent: string,
  originalIsBinary: boolean,
  modifiedIsBinary: boolean,
  filePath?: string,
  /** A side was over the read cap rather than proven binary. */
  tooLarge = false
): GitDiffResult {
  if (originalIsBinary || modifiedIsBinary) {
    const mimeType = filePath
      ? IMAGE_AND_PDF_PREVIEW_MIME_TYPES[filePreviewExtension(filePath)]
      : undefined
    const sides = originalIsBinary
      ? { originalIsBinary: true as const, modifiedIsBinary }
      : { originalIsBinary: false, modifiedIsBinary: true as const }
    return {
      kind: 'binary',
      // Previews decode content as base64, so a text side (symlink target, LFS pointer) must not reach them.
      originalContent: mimeType && !originalIsBinary ? '' : originalContent,
      modifiedContent: mimeType && !modifiedIsBinary ? '' : modifiedContent,
      ...sides,
      // Why: renderer still checks legacy `isImage` before previewing, so set it for PDFs too until the contract is renamed.
      ...(mimeType ? { isImage: true, mimeType } : {}),
      ...(tooLarge ? { tooLarge: true } : {})
    }
  }

  // Why: over the render limit, return metadata instead of huge text so the renderer can show fallback UI.
  const largeDiffRenderLimit = getLargeDiffRenderLimit({ originalContent, modifiedContent })
  return largeDiffRenderLimit.limited
    ? emptyTextDiffResult(largeDiffRenderLimit)
    : textDiffResult(originalContent, modifiedContent)
}

type LimitedDiff = Extract<ReturnType<typeof getLargeDiffRenderLimit>, { limited: true }>

export function emptyTextDiffResult(largeDiffRenderLimit?: LimitedDiff) {
  return textDiffResult('', '', largeDiffRenderLimit)
}

function textDiffResult(originalContent: string, modifiedContent: string, limit?: LimitedDiff) {
  return {
    kind: 'text' as const,
    originalContent,
    modifiedContent,
    originalIsBinary: false as const,
    modifiedIsBinary: false as const,
    ...(limit && { largeDiffRenderLimit: limit })
  }
}
