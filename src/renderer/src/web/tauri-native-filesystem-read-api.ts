import type { FilesystemApi } from '../../../shared/desktop-api/api/filesystem/filesystem-api'
import type { RuntimeFileReadChunkResult } from '../../../shared/file-content/runtime-file-read'
import type { DirEntry } from '../../../shared/file-listing/directory-entry'
import type { SearchResult } from '../../../shared/file-search/code-search-types'
import type { FsChangedPayload } from '../../../shared/file-watch/filesystem-change-event'
import {
  PATH_OUTSIDE_ALLOWED_DIRECTORIES,
  formatUncHostNotAllowedMessage,
  type LocalFileAccess
} from '../../../shared/file-access/local-file-access'
import { extractUncShareHost, isDeviceNamespaceUncPath } from '../../../shared/file-access/unc-host'
import { isWslUncPath } from '../../../shared/file-access/wsl-paths'
import { mayAccessLocalPathWithoutUncPrompt } from '@/lib/files/access/unc-host-local-path-gate'
import { invokeNative, listenNative } from './tauri-native-host'
import { checkNativeWslPath } from './tauri-native-wsl-path'

/** User-named files may ask for approval; every other read of an external share is simply denied. */
function assertLocalReadAllowed(filePath: string, access?: LocalFileAccess): void {
  if (mayAccessLocalPathWithoutUncPrompt(filePath)) {
    return
  }
  const host = extractUncShareHost(filePath)
  throw new Error(
    host && access?.kind === 'user-file' && !isDeviceNamespaceUncPath(filePath)
      ? formatUncHostNotAllowedMessage(host)
      : PATH_OUTSIDE_ALLOWED_DIRECTORIES
  )
}

// The runtime fallback needs an owning worktree, which a user-opened local file may not have.
function isNativeUserFile(args: { filePath: string; access?: LocalFileAccess }): boolean {
  return args.access?.kind === 'user-file' && !isWslUncPath(args.filePath)
}

export type NativeFilesystemFallback = Pick<
  FilesystemApi['fs'],
  | 'readDir'
  | 'readFile'
  | 'readFileChunk'
  | 'stat'
  | 'pathExists'
  | 'listFiles'
  | 'search'
  | 'watchWorktree'
  | 'unwatchWorktree'
>

/** Native local filesystem read, search, and watch overrides for Tauri. */
export function createTauriNativeFilesystemReadApi(
  fallback?: NativeFilesystemFallback
): Partial<FilesystemApi['fs']> {
  return {
    readFile: async (args) => {
      if (args.connectionId && fallback) {
        return fallback.readFile(args)
      }
      assertLocalReadAllowed(args.filePath, args.access)
      if (
        fallback &&
        (args.includeLocalLogMetadata ||
          ((args.wakeWslDistro || args.rangePreview) && !isNativeUserFile(args)))
      ) {
        return fallback.readFile(args)
      }
      await checkNativeWslPath(args.filePath)
      return invokeNative('mio_read_file', {
        args: { filePath: args.filePath }
      })
    },
    readFileChunk: async (args) => {
      if (args.connectionId && fallback) {
        return fallback.readFileChunk(args)
      }
      assertLocalReadAllowed(args.filePath, args.access)
      if (args.wakeWslDistro && fallback && !isNativeUserFile(args)) {
        return fallback.readFileChunk(args)
      }
      await checkNativeWslPath(args.filePath)
      return invokeNative<RuntimeFileReadChunkResult>('mio_read_file_chunk', {
        args: {
          filePath: args.filePath,
          offset: args.offset,
          length: args.length
        }
      })
    },
    stat: async (args) => {
      if (args.connectionId && fallback) {
        return fallback.stat(args)
      }
      assertLocalReadAllowed(args.filePath, args.access)
      if (args.wakeWslDistro && fallback && !isNativeUserFile(args)) {
        return fallback.stat(args)
      }
      await checkNativeWslPath(args.filePath)
      return invokeNative('mio_stat', {
        args: { filePath: args.filePath, includeFileIdentity: args.includeFileIdentity }
      })
    },
    pathExists: async (args) => {
      if (args.connectionId && fallback) {
        return fallback.pathExists(args)
      }
      if (!mayAccessLocalPathWithoutUncPrompt(args.filePath)) {
        return false
      }
      await checkNativeWslPath(args.filePath)
      return invokeNative<boolean>('mio_path_exists', { path: args.filePath })
    },
    watchWorktree: async (args) => {
      if (args.connectionId && fallback) {
        return fallback.watchWorktree(args)
      }
      assertLocalReadAllowed(args.worktreePath)
      await checkNativeWslPath(args.worktreePath)
      await invokeNative('mio_watch_worktree', { worktreePath: args.worktreePath })
      return undefined
    },
    unwatchWorktree: async (args) => {
      if (args.connectionId && fallback) {
        return fallback.unwatchWorktree(args)
      }
      await invokeNative('mio_unwatch_worktree', { worktreePath: args.worktreePath })
      return undefined
    },
    onFsChanged: (callback) => listenNative<FsChangedPayload>('fs:changed', callback),
    readDir: async (args) => {
      if (args.connectionId && fallback) {
        return fallback.readDir(args)
      }
      assertLocalReadAllowed(args.dirPath, args.access)
      if (args.wakeWslDistro && fallback) {
        return fallback.readDir(args)
      }
      await checkNativeWslPath(args.dirPath)
      return invokeNative<DirEntry[]>('mio_read_dir', {
        args: {
          dirPath: args.dirPath,
          followSymlinks: args.followSymlinks,
          includeModifiedTime: args.includeModifiedTime
        }
      })
    },
    listFiles: async (args) => {
      if (args.connectionId && fallback) {
        return fallback.listFiles(args)
      }
      assertLocalReadAllowed(args.rootPath)
      await checkNativeWslPath(args.rootPath)
      return invokeNative<string[]>('mio_list_files', {
        args: {
          rootPath: args.rootPath,
          excludePaths: args.excludePaths,
          maxResults: args.maxResults,
          searchQuery: args.searchQuery,
          candidatePaths: args.candidatePaths,
          includeIgnored: args.includeIgnored,
          followSymlinks: args.followSymlinks,
          nameFilter: args.nameFilter
        }
      })
    },
    search: async (args) => {
      if (args.connectionId && fallback) {
        return fallback.search(args)
      }
      assertLocalReadAllowed(args.rootPath)
      await checkNativeWslPath(args.rootPath)
      return invokeNative<SearchResult>('mio_search_files', {
        args: {
          query: args.query,
          rootPath: args.rootPath,
          caseSensitive: args.caseSensitive,
          wholeWord: args.wholeWord,
          useRegex: args.useRegex,
          includePattern: args.includePattern,
          excludePattern: args.excludePattern,
          maxResults: args.maxResults
        }
      })
    }
  }
}
