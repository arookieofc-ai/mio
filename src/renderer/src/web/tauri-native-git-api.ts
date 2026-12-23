import type { PreloadApi } from '../../../shared/desktop-api/api-types'
import type { GitDiffResult } from '../../../shared/git/diff/git-diff-compare-types'
import type { GitStatusResult } from '../../../shared/git/status/git-status-types'
import { isWslUncPath } from '../../../shared/file-access/wsl-paths'
import { invokeNative, isTauriNativeHost } from './tauri-native-host'

type NativeGitFallback = Pick<PreloadApi['git'], 'status' | 'diff' | 'checkIgnored'>

/** Native git inspection overrides for local repositories in Tauri. */
export function createTauriNativeGitApi(fallback?: NativeGitFallback): Partial<PreloadApi['git']> {
  if (!isTauriNativeHost()) {
    return {}
  }
  return {
    status: async (args) => {
      // A WSL UNC path reaches the runtime gate: passive reads refuse a stopped distro instead of probing it.
      if (
        (args.connectionId ||
          args.wakeWslDistro ||
          args.branchLineTotalMergeBase ||
          isWslUncPath(args.worktreePath)) &&
        fallback
      ) {
        return fallback.status(args)
      }
      return invokeNative<GitStatusResult>('mio_git_status', {
        args: {
          worktreePath: args.worktreePath,
          includeIgnored: args.includeIgnored,
          includeLineStats: args.includeLineStats
        }
      })
    },
    diff: async (args) => {
      if (
        (args.connectionId || args.wakeWslDistro || isWslUncPath(args.worktreePath)) &&
        fallback
      ) {
        return fallback.diff(args)
      }
      return invokeNative<GitDiffResult>('mio_git_diff', {
        args: {
          worktreePath: args.worktreePath,
          filePath: args.filePath,
          staged: args.staged,
          compareAgainstHead: args.compareAgainstHead,
          oldPath: args.oldPath
        }
      })
    },
    checkIgnored: async (args) => {
      if ((args.connectionId || isWslUncPath(args.worktreePath)) && fallback) {
        return fallback.checkIgnored(args)
      }
      return invokeNative<string[]>('mio_git_check_ignored', {
        args: {
          worktreePath: args.worktreePath,
          paths: args.paths
        }
      })
    }
  }
}
