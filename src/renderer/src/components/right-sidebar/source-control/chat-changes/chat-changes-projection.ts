import { aggregateChatTurnDiffFiles } from '@/store/native-chat/chat-turn-diffs-summary'
import {
  getRuntimePathBasename,
  normalizeRuntimePathSeparators,
  relativePathInsideRoot
} from '../../../../../../shared/file-access/cross-platform-path'
import type { NativeChatTurnDiffFile } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import type { ChatTurnDiffSessionRecord } from '@/store/native-chat/chat-turn-diffs-store'
import {
  matchesSearchWords,
  toSearchWords
} from '../../../../../../shared/quick-open/composed-search-text'

export type ChatChangesViewMode = 'current-turn' | 'by-turn' | 'session'

export type ChatChangeDisplayPath = {
  fileName: string
  relativePath: string
  dirPath: string
}

export function formatChatChangeDisplayPath(
  filePath: string,
  rootPath?: string | null
): ChatChangeDisplayPath {
  let relativePath = filePath
  if (rootPath) {
    const inside = relativePathInsideRoot(rootPath, filePath)
    if (inside !== null && inside !== '') {
      relativePath = inside
    }
  }
  const normalized = normalizeRuntimePathSeparators(relativePath)
  const fileName = getRuntimePathBasename(normalized) || normalized
  const lastSlash = normalized.lastIndexOf('/')
  const dirPath = lastSlash > 0 ? normalized.slice(0, lastSlash) : ''
  return { fileName, relativePath: normalized, dirPath }
}

export function aggregateChatSessionFiles(
  record: Pick<ChatTurnDiffSessionRecord, 'turnOrder' | 'turnDiffs' | 'fileLinkContext'>,
  rootPath?: string | null
): NativeChatTurnDiffFile[] {
  return aggregateChatTurnDiffFiles(record, rootPath)
}

export function filterChatChangeFiles(
  files: readonly NativeChatTurnDiffFile[],
  query: string,
  rootPath?: string | null
): readonly NativeChatTurnDiffFile[] {
  const words = toSearchWords(query)
  if (!words.length) {
    return files
  }
  return files.filter((file) => {
    const display = formatChatChangeDisplayPath(file.path, rootPath)
    return matchesSearchWords(`${display.relativePath}\n${file.path}`.toLowerCase(), words)
  })
}
