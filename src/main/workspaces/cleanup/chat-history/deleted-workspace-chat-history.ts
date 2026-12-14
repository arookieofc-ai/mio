import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'
import {
  AI_VAULT_SCOPE_PATHS_MAX_COUNT,
  type AiVaultSession
} from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { deleteHostAiVaultSessionsPermanently } from '../../../ai-vault/deletion/host-session-delete'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { readListedFolders, readWorkspaceParents } from './deleted-workspace-folders'
import {
  sweepGoneWorkspaceFolderGroups,
  type ChatHistorySweepResult,
  type GoneFolderGroupKeptCounts
} from './gone-workspace-folder-groups'
import {
  forgetHostNativeChats,
  listHostNativeChats,
  nativeChatWorkspaceFolder
} from './deleted-workspace-native-chats'
import { isChatStillIdleInGoneFolder } from './transcript-last-cwd'
import { checkCodexRolloutStillIdleInGoneFolder } from './codex-rollout-last-cwd'
import {
  createCodexRolloutDeleteKeptCounts,
  deleteCodexRolloutsPermanently,
  type CodexRolloutDeleteKeptCounts
} from '../../../codex/history/cleanup/codex-rollout-permanent-delete'
import { listHostCodexRolloutHomes } from '../../../codex/history/cleanup/codex-host-rollout-homes'
import { createCodexRolloutHistoryReferencesClient } from '../../../codex/history/cleanup/codex-rollout-history-references-client'
import {
  createCodexWriterLockSession,
  prepareCodexRolloutWriterLocks
} from '../../../codex/history/cleanup/codex-rollout-writer-lock'
import { createCodexRolloutStateReconciler } from '../../../codex/history/cleanup/codex-rollout-state-reconciliation'
import { createHostChatHistorySessionLister } from '../../../codex/history/cleanup/codex-archived-rollout-discovery'
import {
  buildChatHistorySweepSummary,
  logChatHistorySweepSummary,
  type ChatHistorySweepKeptCounts,
  type ChatHistorySweepSummary
} from './chat-history-sweep-summary'
import { classifySession, type SweptSession } from './swept-transcript-eligibility'

export type { ChatHistorySweepKeptCounts, ChatHistorySweepResult, ChatHistorySweepSummary }
export type ChatHistoryTarget = Pick<AiVaultSession, 'agent' | 'filePath'>

export type ChatHistorySweepDeps = {
  store: RuntimeStore
  now: number
  signal?: AbortSignal
  /** Sessions whose cwd is inside one of `scopePaths`, at most AI_VAULT_SCOPE_PATHS_MAX_COUNT of them. */
  listSessions: (scopePaths: string[], signal?: AbortSignal) => Promise<SweptSession[]>
  /**
   * `shouldDelete` runs right before each removal, after any earlier removal in the batch;
   * `stillGone` is its cheap part (setting, rows, folder) for a last check nearest the unlink.
   */
  deleteSessions: (
    targets: ChatHistoryTarget[],
    shouldDelete: (target: ChatHistoryTarget) => Promise<boolean>,
    stillGone: () => Promise<boolean>
  ) => Promise<ChatHistorySweepResult>
  /** Mio's own chats on this host; absent sweeps none. */
  listNativeChats?: () => readonly AgentSessionRecord[]
  /** `shouldForget` runs right before each chat's deletion. */
  forgetNativeChats?: (
    chats: AgentSessionRecord[],
    shouldForget: (chat: AgentSessionRecord) => Promise<boolean>
  ) => Promise<ChatHistorySweepResult>
  /** Read before each deletion: the user may turn the setting off while a long scan runs. */
  isEnabled: () => boolean
  codexKept?: CodexRolloutDeleteKeptCounts
  prepareTargets?: (targets: readonly ChatHistoryTarget[]) => Promise<void>
  onSummary?: (summary: ChatHistorySweepSummary) => void
  /** Continue the transcript sweep after this folder key; set when an earlier pass ran out of budget. */
  resumeAfter?: string
  /** Stop the transcript sweep once this `performance.now()` deadline passes. */
  budgetEndsAt?: number
}
export type ChatHistorySweepOptions = Pick<ChatHistorySweepDeps, 'resumeAfter' | 'budgetEndsAt'>

/** Scope-only listing caps its paths, so a host with many workspace directories lists in batches. */
async function listInScope(
  deps: ChatHistorySweepDeps,
  scopePaths: string[]
): Promise<SweptSession[]> {
  const sessions = new Map<string, SweptSession>()
  for (let start = 0; start < scopePaths.length; start += AI_VAULT_SCOPE_PATHS_MAX_COUNT) {
    const batch = scopePaths.slice(start, start + AI_VAULT_SCOPE_PATHS_MAX_COUNT)
    for (const session of await deps.listSessions(batch, deps.signal)) {
      sessions.set(session.filePath, session)
    }
  }
  return [...sessions.values()]
}

/** Deletes transcripts and Mio chats whose Mio workspace folder is gone, however the workspace was deleted. */
export async function sweepDeletedWorkspaceChatHistory(
  deps: ChatHistorySweepDeps
): Promise<ChatHistorySweepResult> {
  const result: ChatHistorySweepResult = { deleted: 0, failed: 0, freedBytes: 0 }
  const foldersStarted = performance.now()
  const listed = await readListedFolders(deps.store)
  // A listed path whose symlinks couldn't be followed could protect any folder: prove nothing.
  if (!listed.complete) {
    console.info('[workspace-cleanup] Chat history sweep skipped: listed folders incomplete')
    return deps.resumeAfter ? { ...result, resumeAfter: deps.resumeAfter } : result
  }
  const parents = await readWorkspaceParents(deps.store, listed)
  if (parents.ids.size === 0) {
    if (deps.isEnabled()) {
      console.info('[workspace-cleanup] Chat history sweep skipped: no workspace parent folders')
    }
    return result
  }
  const foldersMs = performance.now() - foldersStarted
  // Run Mio's own chats first so a long transcript pass cannot starve them.
  const { listNativeChats, forgetNativeChats } = deps
  const nativeChats =
    listNativeChats && forgetNativeChats
      ? await sweepGoneWorkspaceFolderGroups(
          {
            store: deps.store,
            signal: deps.signal,
            listed,
            parentIds: parents.ids,
            isEnabled: deps.isEnabled
          },
          listNativeChats().flatMap((record) => {
            const path = nativeChatWorkspaceFolder(record, deps.now)
            return path ? [{ path, chat: record }] : []
          }),
          (_key, chats, stillGone) => forgetNativeChats(chats, stillGone)
        )
      : result
  const groupKept: GoneFolderGroupKeptCounts = {
    stillExists: 0,
    notInParent: 0,
    listedClaim: 0,
    stillAllowedFalse: 0
  }
  const kept = { idleGrace: 0, resumedElsewhere: 0, unreadable: 0 }
  const scope = { ...deps, listed, parentIds: parents.ids, kept: groupKept }
  const listStarted = performance.now()
  const sessions = deps.isEnabled() ? await listInScope(deps, parents.scopePaths) : []
  const listMs = Math.round(foldersMs + (performance.now() - listStarted))
  const transcriptsStarted = performance.now()
  const candidates: { path: string; chat: ChatHistoryTarget }[] = []
  for (const session of sessions) {
    if (!session.cwd) {
      continue
    }
    const status = classifySession(session, deps.now)
    if (status === 'sweepable') {
      candidates.push({
        path: session.cwd,
        chat: { agent: session.agent, filePath: session.filePath }
      })
    } else if (status === 'idleGrace') {
      kept.idleGrace += 1
    }
  }
  const transcripts = await sweepGoneWorkspaceFolderGroups(
    scope,
    // The recorded cwd only: cached scope aliases can describe an earlier symlink target.
    candidates,
    // Reading one transcript can take a while, so each is checked right before its own removal:
    // the slow transcript reads first, then the cheap folder and row checks nearest the rm.
    (key, targets, stillGone) =>
      deps.deleteSessions(
        targets,
        async (target) => {
          if (target.agent === 'codex') {
            const verdict = await checkCodexRolloutStillIdleInGoneFolder(
              target.filePath,
              key,
              Date.now()
            )
            if (verdict !== 'eligible') {
              kept[verdict] += 1
              return false
            }
            if (!(await stillGone())) {
              groupKept.stillAllowedFalse += 1
              return false
            }
            return true
          }
          return (
            (await isChatStillIdleInGoneFolder(target.filePath, key, Date.now())) && stillGone()
          )
        },
        stillGone
      ),
    deps.prepareTargets ? (groups) => deps.prepareTargets?.(groups.flat()) : undefined
  )
  const transcriptsMs = Math.round(performance.now() - transcriptsStarted)
  if (deps.isEnabled()) {
    const summary = buildChatHistorySweepSummary({
      listed: sessions.length,
      transcripts,
      groupKept,
      ...kept,
      codexKept: deps.codexKept,
      listMs,
      transcriptsMs
    })
    ;(deps.onSummary ?? logChatHistorySweepSummary)(summary)
  }
  const merged: ChatHistorySweepResult = {
    deleted: transcripts.deleted + nativeChats.deleted,
    failed: transcripts.failed + nativeChats.failed,
    freedBytes: transcripts.freedBytes + nativeChats.freedBytes,
    ...(transcripts.codexReconciliation
      ? { codexReconciliation: transcripts.codexReconciliation }
      : {})
  }
  return transcripts.resumeAfter !== undefined
    ? { ...merged, resumeAfter: transcripts.resumeAfter }
    : merged
}

/** The sweep against this host's real session history: AI Vault's listing and its validated delete. */
export function deleteChatHistoryOfDeletedWorkspaces(
  store: RuntimeStore,
  signal: AbortSignal,
  options?: ChatHistorySweepOptions
): Promise<ChatHistorySweepResult> {
  // One fork index for the whole sweep, in its own worker: each gone folder's batch reuses it.
  const references = createCodexRolloutHistoryReferencesClient(signal)
  const writerLocks = createCodexWriterLockSession()
  const reconciler = createCodexRolloutStateReconciler()
  const codexKept = createCodexRolloutDeleteKeptCounts()
  const listCodexHomes = () => listHostCodexRolloutHomes(store.getSettings())
  const now = Date.now()
  return sweepDeletedWorkspaceChatHistory({
    store,
    now,
    signal,
    ...options,
    codexKept,
    prepareTargets: (targets) =>
      prepareCodexRolloutWriterLocks(writerLocks, targets, listCodexHomes, signal),
    listSessions: createHostChatHistorySessionLister(listCodexHomes, now),
    deleteSessions: async (targets, shouldDelete, stillGone) => {
      const isCodex = (target: ChatHistoryTarget): boolean => target.agent === 'codex'
      const others = targets.filter((target) => !isCodex(target))
      const codex = targets.filter(isCodex)
      const empty: ChatHistorySweepResult = { deleted: 0, failed: 0, freedBytes: 0 }
      const swept =
        others.length > 0 ? await deleteHostAiVaultSessionsPermanently(others, shouldDelete) : empty
      // AI Vault lists one name per rollout and refuses Codex deletes: links would bring it back.
      const rollouts =
        codex.length > 0
          ? await deleteCodexRolloutsPermanently(
              codex,
              shouldDelete,
              listCodexHomes,
              references,
              stillGone,
              { writerLocks, reconciler, kept: codexKept, signal }
            )
          : empty
      return {
        deleted: swept.deleted + rollouts.deleted,
        failed: swept.failed + rollouts.failed,
        freedBytes: swept.freedBytes + rollouts.freedBytes,
        ...(rollouts.codexReconciliation
          ? { codexReconciliation: rollouts.codexReconciliation }
          : {})
      }
    },
    listNativeChats: listHostNativeChats,
    forgetNativeChats: forgetHostNativeChats,
    isEnabled: () => store.getSettings().deleteChatHistoryWithWorkspace === true
  }).finally(async () => {
    await references.save()
    await references.close()
  })
}
