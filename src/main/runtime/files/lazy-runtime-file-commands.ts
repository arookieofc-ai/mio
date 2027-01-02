import { lazyCommandSurface } from '../construction/lazy-command'
import type { RuntimeFileCommandHost } from './file-command-host'

const NAMED = { namedFields: true }

export function createLazyRuntimeFileSearch(host: RuntimeFileCommandHost) {
  return lazyCommandSurface(
    () => import('./search/file-search').then(({ RuntimeFileSearch: Ctor }) => new Ctor(host)),
    [
      'listMobileFiles',
      'searchMobileFilePaths',
      'searchQuickOpenFilePaths',
      'searchRuntimeFiles',
      'listRuntimeFiles'
    ],
    NAMED
  )
}

export function createLazyRuntimeFileAccess(host: RuntimeFileCommandHost) {
  return lazyCommandSurface(
    () => import('./file-access').then(({ RuntimeFileAccess: Ctor }) => new Ctor(host)),
    [
      'openMobileFile',
      'openMobileDiff',
      'listRuntimeMarkdownDocuments',
      'pathsExistRuntimeFiles',
      'statRuntimeFile'
    ],
    NAMED
  )
}

export function createLazyRuntimeFileReads(host: RuntimeFileCommandHost) {
  return lazyCommandSurface(
    () => import('./file-reads').then(({ RuntimeFileReads: Ctor }) => new Ctor(host)),
    [
      'readMobileFile',
      'readFileExplorerPreview',
      'readChatImagePreview',
      'readFileExplorerChunk',
      'readHostFileChunk',
      'readDocPreviewFile',
      'readDocPreviewChunk'
    ],
    NAMED
  )
}

export function createLazyRuntimeFileMutations(host: RuntimeFileCommandHost) {
  return lazyCommandSurface(
    () => import('./file-mutations').then(({ RuntimeFileMutations: Ctor }) => new Ctor(host)),
    [
      'writeFileExplorerFile',
      'formatFileExplorerText',
      'writeFileExplorerFileBase64',
      'writeFileExplorerFileBase64Chunk',
      'createFileExplorerFile',
      'createFileExplorerDir',
      'createFileExplorerDirNoClobber',
      'commitFileExplorerUpload',
      'replaceFileExplorerFileWithUpload',
      'renameFileExplorerPath',
      'copyFileExplorerPath',
      'deleteFileExplorerPath'
    ],
    NAMED
  )
}

export type RuntimeFileSearchSurface = ReturnType<typeof createLazyRuntimeFileSearch>
export type RuntimeFileAccessSurface = ReturnType<typeof createLazyRuntimeFileAccess>
export type RuntimeFileReadsSurface = ReturnType<typeof createLazyRuntimeFileReads>
export type RuntimeFileMutationsSurface = ReturnType<typeof createLazyRuntimeFileMutations>
