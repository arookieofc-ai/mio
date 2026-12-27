import { afterEach, describe, expect, it } from 'vitest'
import {
  isNativeChatStagedFileInScope,
  reconcileNativeChatStagedDraft,
  releaseNativeChatStagedFiles,
  restoreUndoneNativeChatStagedFiles,
  stageNativeChatDraftFile
} from './native-chat-draft-attachment-staging'

describe('native-chat staged draft history', () => {
  const scope = 'draft:history'
  const path = '/tmp/attachment.txt'
  const reference = '@"/tmp/attachment.txt"'

  afterEach(() => {
    releaseNativeChatStagedFiles(scope)
  })

  it('restores a staged file only when undo brings its reference back', () => {
    stageNativeChatDraftFile(scope, path)
    reconcileNativeChatStagedDraft(scope, { text: reference, images: [] })
    reconcileNativeChatStagedDraft(scope, { text: 'gone', images: [] })
    expect(isNativeChatStagedFileInScope(scope, path)).toBe(false)

    restoreUndoneNativeChatStagedFiles(scope, { text: reference })

    expect(isNativeChatStagedFileInScope(scope, path)).toBe(true)
    reconcileNativeChatStagedDraft(scope, { text: 'typed again', images: [] })
    reconcileNativeChatStagedDraft(scope, { text: reference, images: [] })
    expect(isNativeChatStagedFileInScope(scope, path)).toBe(false)
  })
})
