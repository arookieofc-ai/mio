import { translate as t } from '@/i18n/i18n'
import { joinPath } from '@/lib/path'
import { createCopyNameReservations } from '../../../../../../shared/file-import/import-copy-name'
import { copyRuntimeWorkspaceEntry } from '@/runtime/files/mutations/runtime-workspace-entry-copy'
import { readRuntimeDirectoryPage } from '@/runtime/files/reads/runtime-directory-page-client'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import type { ConfirmationDialogContextValue } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { extractIpcErrorMessage, moveFileOnDisk } from '@/lib/editor/file-operations/rename-file'
import {
  isPathInsideOrEqual,
  isCaseInsensitiveRuntimeRoot,
  isRuntimePathAbsolute,
  isWindowsAbsolutePathLike,
  normalizeRuntimePathForComparison as pathKey,
  relativePathInsideRoot
} from '../../../../../../shared/file-access/cross-platform-path'
import type { DirEntryCursor } from '../../../../../../shared/file-listing/file-dir-page'
import { compareDirEntries } from '../../../../../../shared/file-listing/file-name-sort'
import { selectFileExplorerMutationRoots } from './file-explorer-mutation-roots'
import { captureFileExplorerOperationGuard } from '../navigation/file-explorer-operation-owner'
import { parentDirForWatchPath } from '../watching/file-explorer-watch-path'
import type { TreeNode } from '../tree/file-explorer-types'

export const MOVE_FOLDER_PAGE_SIZE = 150

export type ExplorerTransferKind = 'move' | 'copy'

export function explorerTransferSourceAllowed(node: TreeNode, kind: ExplorerTransferKind) {
  if (
    kind === 'copy' &&
    (node.isSymlink ||
      node.operationOwner?.kind === 'ssh' ||
      (node.operationOwner?.kind === 'runtime' &&
        node.operationOwner.executionHostId.startsWith('ssh:')))
  ) {
    return false
  }
  return !node.outsideProject && node.operationOwner && node.operationOwner.kind !== 'unresolved'
}

export function parseMoveDestination(root: string, input: string): string | null {
  const windows = isWindowsAbsolutePathLike(root)
  const relative = isRuntimePathAbsolute(input, windows ? 'windows' : 'posix')
    ? relativePathInsideRoot(root, input)
    : input
  if (relative === null) {
    return null
  }
  const path = (windows ? relative.replace(/\\/g, '/') : relative).replace(/\/+$/, '')
  if (path === '' || path === '.') {
    return ''
  }
  return path.includes('\0') ||
    path
      .split('/')
      .some(
        (part) =>
          !part ||
          part === '.' ||
          part === '..' ||
          part.toLowerCase() === '.git' ||
          (windows && /[:*?"<>|]|[. ]$/.test(part))
      )
    ? null
    : path
}

export function prepareExplorerTransfer(
  worktreeId: string,
  root: string,
  nodes: readonly TreeNode[],
  kind: ExplorerTransferKind = 'move'
) {
  if (
    nodes.length === 0 ||
    nodes.some(
      (node) =>
        !explorerTransferSourceAllowed(node, kind) || !relativePathInsideRoot(root, node.path)
    )
  ) {
    throw new Error(
      kind === 'copy'
        ? t('explorerCopy.source', 'Select regular files or folders in this workspace.')
        : t('explorerMove.source', 'Select items inside the same workspace.')
    )
  }
  const roots = selectFileExplorerMutationRoots(nodes)
  const guards = roots.map((node) =>
    captureFileExplorerOperationGuard(worktreeId, node.operationOwner)
  )
  const guard = guards[0]
  const context: RuntimeFileOperationArgs = { ...guard.route, worktreeId, worktreePath: root }
  const initialFolder = relativePathInsideRoot(root, parentDirForWatchPath(roots[0].path)) ?? ''
  const foldCase = isCaseInsensitiveRuntimeRoot(root)
  const nameKey = (name: string) => (foldCase ? name.toLowerCase() : name)

  async function readPage(folder: string, after?: DirEntryCursor) {
    guard.assertCurrent()
    const page = await readRuntimeDirectoryPage(
      context,
      folder,
      { after, limit: MOVE_FOLDER_PAGE_SIZE },
      { followSymlinks: false, wakeWslDistro: true }
    )
    guard.assertCurrent()
    const last = page.entries.at(-1)
    const next =
      page.hasMore && last ? { name: last.name, isDirectory: last.isDirectory } : undefined
    if (page.hasMore && (!next || (after && compareDirEntries(next, after) <= 0))) {
      throw new Error(t('explorerMove.incomplete', 'The folder listing did not finish. Try again.'))
    }
    return { entries: page.entries, next }
  }

  async function* pages(folder: string) {
    let after: DirEntryCursor | undefined
    do {
      const page = await readPage(folder, after)
      yield page.entries
      after = page.next
    } while (after)
  }

  function plan(target: string) {
    const folder = joinPath(root, target)
    if (roots.some((node) => isPathInsideOrEqual(node.path, folder))) {
      throw new Error(
        t('explorerMove.descendant', 'Choose a destination outside the selected items.')
      )
    }
    const seen = new Set<string>()
    const items = roots.flatMap((node, index) => {
      const destination = joinPath(folder, node.name)
      const name = nameKey(node.name)
      if (kind === 'move' && seen.has(name)) {
        throw new Error(
          t('explorerMove.collision', '“{{name}}” already exists in the destination.', {
            name: node.name
          })
        )
      }
      seen.add(name)
      return kind === 'move' && pathKey(node.path) === pathKey(destination)
        ? []
        : [{ node, destination, guard: guards[index] }]
    })
    if (!items.length) {
      throw new Error(
        t('explorerMove.sameFolder', 'The selected items are already in this folder.')
      )
    }
    return { folder, items }
  }

  async function verifyExistingFolder(target: string) {
    let folder = root
    for (const name of target ? target.split('/') : []) {
      let matched = false
      for await (const entries of pages(folder)) {
        const entry = entries.find((item) => nameKey(item.name) === nameKey(name))
        if (entry) {
          if (entry.isDirectory && !entry.isSymlink) {
            folder = joinPath(folder, entry.name)
            matched = true
          }
          break
        }
      }
      if (!matched) {
        throw new Error(
          t('explorerMove.realFolder', 'Choose an existing folder inside this workspace.')
        )
      }
    }
  }

  async function run(
    target: string,
    confirmRefactor: ConfirmationDialogContextValue,
    refreshDir: (path: string) => Promise<void>
  ) {
    const { folder, items } = plan(target)
    await verifyExistingFolder(target)
    const copies = kind === 'copy' ? createCopyNameReservations(nameKey) : undefined
    const names = new Set(copies ? [] : items.map(({ node }) => nameKey(node.name)))
    for await (const entries of pages(folder)) {
      if (copies) {
        for (const entry of entries) {
          copies.add(entry.name)
        }
        continue
      }
      const conflict = entries.find((entry) => names.has(nameKey(entry.name)))
      if (conflict) {
        throw new Error(
          t('explorerMove.collision', '“{{name}}” already exists in the destination.', {
            name: conflict.name
          })
        )
      }
    }
    const completed: string[] = []
    for (const entry of items) {
      try {
        if (copies) {
          const name = copies.reserve(entry.node.name)
          const destination = joinPath(folder, name)
          const route = entry.guard.assertCurrent()
          await copyRuntimeWorkspaceEntry(
            { ...context, ...route },
            entry.node.path,
            destination,
            entry.node.isDirectory ? 'directory' : 'file',
            entry.guard.assertCurrent
          )
          completed.push(destination)
          continue
        }
        const result = await moveFileOnDisk({
          from: entry.node.path,
          to: entry.destination,
          worktreeId,
          worktreePath: root,
          guard: entry.guard,
          confirmRefactor,
          refreshDir
        })
        if (result === 'cancelled') {
          break
        }
        completed.push(entry.destination)
      } catch (error) {
        const message = extractIpcErrorMessage(
          error,
          kind === 'copy'
            ? t('explorerCopy.failed', 'The item could not be copied.')
            : t('explorerMove.failed', 'The item could not be moved.')
        )
        if (!completed.length) {
          throw new Error(message)
        }
        await refreshCopies()
        return { completed, total: items.length, message }
      }
    }
    await refreshCopies()
    return { completed, total: items.length }

    async function refreshCopies() {
      if (kind === 'copy' && completed.length) {
        await refreshDir(folder).catch(() => undefined)
      }
    }
  }

  return {
    worktreeId,
    root,
    kind,
    roots,
    initialFolder,
    plan,
    run,
    assertCurrent: () => guards.forEach((owner) => owner.assertCurrent()),
    readFolders: (target: string, after?: DirEntryCursor) => readPage(joinPath(root, target), after)
  }
}

export type ExplorerTransferRequest = ReturnType<typeof prepareExplorerTransfer>
