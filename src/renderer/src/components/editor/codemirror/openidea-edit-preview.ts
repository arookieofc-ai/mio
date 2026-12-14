import { restoreSourceFormat } from './codemirror-file-format'
import {
  normalizeRuntimePathForComparison,
  resolveRuntimePath
} from '../../../../../shared/file-access/cross-platform-path'
import type {
  OpenIdeaEditStatus,
  OpenIdeaEditTransition,
  OpenIdeaRenamePreview
} from '../../../../../shared/rpc-contract/editor/openidea-workspace-edit'
import { openEditorFilesOnHost } from '@/lib/editor/file-operations/editor-language-host'
import {
  assertDraftsCurrent,
  changed,
  updateOpenFiles,
  type captureDrafts
} from './openidea-workspace-drafts'
import { translate as t } from '@/i18n/i18n'
import { toast } from 'sonner'
import { workspaceResourceTabs } from './openidea-resource-tabs'
import {
  isCurrentEditorSourceWorkspace,
  type EditorSourceWorkspace
} from '@/lib/editor/file-operations/editor-source-location'
import { offerWorkspaceEditUndo } from '../code-intelligence/workspace-edit-history-actions'
import { sendOpenIdeaDocument as send, type OpenIdeaDocumentRoute } from './openidea-document-rpc'
import {
  beginWorkspaceEdit,
  discardWorkspaceEditHistory,
  recordWorkspaceEditHistory,
  restoreWorkspaceEditHistory,
  workspaceEditHistoryAvailable,
  workspaceEditHistoryScope
} from '@/store/code-intelligence/workspace-edit-history'
import {
  receiveWorkspaceEditStatus,
  resultMatchesWorkspaceEdit,
  readEditedDraft
} from './openidea-edit-receipt'

type EditPreviewLease = {
  workspace: EditorSourceWorkspace
  handle: string
  version: number
  route: OpenIdeaDocumentRoute
  draftPaths?: ReadonlySet<string>
  drafts: ReturnType<typeof captureDrafts>
  pins: readonly { handle: string; key: string }[]
  target: { isOwnerCurrent: () => boolean | Promise<boolean>; isCurrent: () => boolean }
  release: () => void
}

export function createEditPreview(
  pinned: EditPreviewLease,
  preview: Pick<OpenIdeaRenamePreview, 'files' | 'ticket' | 'steps'> & { hasCommand?: boolean },
  history: boolean
) {
  const { workspace, handle, version, route, target, draftPaths, release: releaseLease } = pinned
  const ticket = preview.ticket
  const key = (path: string) =>
    normalizeRuntimePathForComparison(resolveRuntimePath(workspace.root, path))
  const resources = preview.steps?.length ? workspaceResourceTabs(workspace, preview.steps) : null
  const changes = new Map(
    preview.files
      .map((file) => [key(file.path), file] as const)
      .filter(([path]) => !resources?.pathEntry(path))
  )
  const textPaths = new Set(changes.keys())
  const editPaths = resources?.withTextPaths(textPaths) ?? { paths: textPaths }
  const anchorMoved = resources?.pathEntry(key(route.relativePath))?.existsAfter === false
  const scope = workspaceEditHistoryScope(
    workspace.worktreeId,
    workspace.root,
    workspace.target.kind === 'environment' ? workspace.target.environmentId : null,
    route.pairingRevision
  )
  assertDraftsCurrent(workspace, pinned.drafts, draftPaths)
  const affected = pinned.pins.filter((pin) => changes.has(pin.key) && pinned.drafts.has(pin.key))
  const originals = new Map([...pinned.drafts].filter(([path]) => textPaths.has(path)))
  const expected = new Map(pinned.drafts)
  let pending = false
  let disposed = false
  let awaitingReceipt: OpenIdeaEditTransition | undefined
  let canUndo = false
  let recorded = false
  let toastOwnsLease = false

  const retained = () => recorded || toastOwnsLease
  function expired() {
    discardWorkspaceEditHistory(ticket)
    return new Error(t('ideFix.historyExpired', 'The workspace edit history has expired.'))
  }
  function updateStatus(status: OpenIdeaEditStatus, transition: OpenIdeaEditTransition) {
    canUndo = status.canUndo
    return resultMatchesWorkspaceEdit(status, transition)
  }

  function offerUndo() {
    if (!recorded) {
      toastOwnsLease = true
    }
    const release = () => {
      toastOwnsLease = false
      if (!recorded && !pending) {
        releaseLease()
      }
    }
    offerWorkspaceEditUndo(undo, release)
  }

  function checkDrafts(transition: OpenIdeaEditTransition) {
    if (transition === 'apply') {
      assertDraftsCurrent(workspace, expected, draftPaths)
    } else {
      const relevant = new Map([...expected].filter(([path]) => textPaths.has(path)))
      assertDraftsCurrent(workspace, relevant, textPaths)
    }
  }

  async function commit(transition: OpenIdeaEditTransition) {
    const applying = transition === 'apply'
    const undoing = transition === 'undo'
    if (
      pending ||
      (disposed && (applying || !retained())) ||
      (awaitingReceipt && awaitingReceipt !== transition)
    ) {
      throw new Error(t('ideFix.historyBusy', 'Another workspace edit is in progress.'))
    }

    const finishScope = beginWorkspaceEdit(scope, editPaths)
    pending = true
    let finishResources = () => {}
    try {
      if (
        !(!applying && retained()
          ? isCurrentEditorSourceWorkspace(workspace, route.pairingRevision)
          : await target.isOwnerCurrent())
      ) {
        throw new Error(changed)
      }
      const receipt = awaitingReceipt
        ? await receiveWorkspaceEditStatus(route, handle, ticket, history)
        : undefined
      if (receipt === null) {
        throw expired()
      }
      const acknowledged = Boolean(receipt && updateStatus(receipt, transition))
      if (!acknowledged) {
        awaitingReceipt = undefined
        if (applying && !target.isCurrent()) {
          throw new Error(changed)
        }
        checkDrafts(transition)
        const protectedFile = openEditorFilesOnHost(
          workspace.target,
          workspace.root,
          workspace.worktreeId
        ).find(
          (file) =>
            changes.has(normalizeRuntimePathForComparison(file.filePath)) &&
            (file.readOnly ||
              file.csvPreviewOnly ||
              file.pendingOwnerMigration ||
              file.externalMutation)
        )
        if (protectedFile) {
          throw new Error(
            `Resolve the read-only or changed file before applying edits: ${protectedFile.relativePath}`
          )
        }
      }
      if (resources) {
        finishResources = await resources.hold(undoing, ticket, acknowledged)
        if (!acknowledged) {
          checkDrafts(transition)
        }
      }
      const args = { handle, ticket, drafts: affected.map((pin) => pin.handle) }
      awaitingReceipt = transition
      // Replay only the same transition when its reply or draft snapshot was lost.
      const result = await send(
        route,
        applying
          ? {
              kind: history ? 'applyWorkspaceEdit' : 'applyRename',
              version,
              ...args,
              retainHistory: history ? true : undefined
            }
          : { kind: undoing ? 'undoWorkspaceEdit' : 'redoWorkspaceEdit', ...args }
      )
      if (result.kind === 'expired') {
        awaitingReceipt = undefined
        throw expired()
      }
      if (result.kind === 'workspaceEditStatus') {
        if (!updateStatus(result, transition)) {
          throw new Error(changed)
        }
      } else if (history || result.kind !== 'renameApplied') {
        throw new Error(changed)
      }
      const updated = new Map<string, string>()
      for (const pin of affected) {
        const text = await readEditedDraft(route, handle, ticket, pin.handle, history)
        const original = originals.get(pin.key)
        if (original) {
          updated.set(pin.key, restoreSourceFormat(original.text, text))
        }
      }
      updateOpenFiles(workspace, changes, expected, updated)
      for (const [key, text] of updated) {
        const previous = expected.get(key)
        if (previous) {
          expected.set(key, { ...previous, text })
        }
      }
      if (
        applying &&
        result.kind === 'workspaceEditStatus' &&
        result.historyRemainingMs &&
        canUndo
      ) {
        recorded = true
        recordWorkspaceEditHistory(
          {
            scope,
            ...editPaths,
            ticket,
            restore: commit,
            release: () => {
              recorded = false
              if (!pending && !toastOwnsLease) {
                releaseLease()
              }
            }
          },
          result.historyRemainingMs
        )
      }
      if (resources) {
        if (applying && anchorMoved && canUndo) {
          // The current editor can unmount when its tab follows the new path.
          offerUndo()
        }
        if (!(await resources.reconcile(undoing))) {
          toast.error(
            t(
              'ideFix.resourceTabsChanged',
              'The edit changed files, but some open tabs could not follow the move.'
            )
          )
        }
      }
      awaitingReceipt = undefined
    } catch (error) {
      if (awaitingReceipt) {
        const receipt = await receiveWorkspaceEditStatus(route, handle, ticket, history).catch(
          () => undefined
        )
        if (receipt === null) {
          awaitingReceipt = undefined
          throw expired()
        }
        if (receipt && !updateStatus(receipt, transition)) {
          awaitingReceipt = undefined
        }
      }
      throw error
    } finally {
      finishResources()
      finishScope()
      pending = false
      if (!retained() && (disposed || (!history && !awaitingReceipt))) {
        releaseLease()
      }
    }
  }

  function undo() {
    return recorded ? restoreWorkspaceEditHistory(scope, 'undo', ticket) : commit('undo')
  }

  return {
    files: preview.files,
    steps: preview.steps,
    hasCommand: preview.hasCommand ?? false,
    get awaitingReceipt() {
      return awaitingReceipt !== undefined
    },
    get canUndo() {
      return (
        canUndo &&
        !anchorMoved &&
        (!recorded || workspaceEditHistoryAvailable(scope, 'undo', ticket))
      )
    },
    apply: () => commit('apply'),
    undo,
    dispose() {
      disposed = true
      if (!pending && !retained()) {
        releaseLease()
      }
    }
  }
}
