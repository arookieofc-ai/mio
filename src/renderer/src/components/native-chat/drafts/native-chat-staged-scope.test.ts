import { expect, it } from 'vitest'
import {
  isNativeChatStagedFileInScope,
  moveNativeChatStagedFiles,
  releaseNativeChatStagedFiles,
  stageNativeChatDraftFile
} from './native-chat-draft-attachment-staging'

it('moves staged file scope snapshots with the draft and clears them on release', () => {
  const source = 'agent-session:scope-source'
  const target = 'agent-session:scope-target'
  stageNativeChatDraftFile(source, '/tmp/one.txt')
  stageNativeChatDraftFile(target, '/tmp/two.txt')
  expect(isNativeChatStagedFileInScope(source, '/tmp/one.txt')).toBe(true)
  moveNativeChatStagedFiles(source, target)
  expect(isNativeChatStagedFileInScope(source, '/tmp/one.txt')).toBe(false)
  expect(isNativeChatStagedFileInScope(target, '/tmp/one.txt')).toBe(true)
  expect(isNativeChatStagedFileInScope(target, '/tmp/two.txt')).toBe(true)
  releaseNativeChatStagedFiles(target)
  expect(isNativeChatStagedFileInScope(target, '/tmp/one.txt')).toBe(false)
  expect(isNativeChatStagedFileInScope(target, '/tmp/two.txt')).toBe(false)
})
