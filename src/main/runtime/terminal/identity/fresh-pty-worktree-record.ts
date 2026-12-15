import { cloneAgentSessionOwnerBinding } from '../../../../shared/agent-session/lifecycle/leases/claimed-agent-pty-owner-snapshot'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import { parseAppSshPtyId } from '../../../../shared/remote-runtime/ssh/ssh-pty-id'
import { splitWorktreeIdForFilesystem } from '../../../../shared/worktree/id'
import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../shared/workspace-layout/layout-owner-switch'
import type { RuntimePtyWorktreeRecord } from '../records/runtime-terminal-state-records'

export type PtyWorktreeRecordSeed = Partial<
  Pick<
    RuntimePtyWorktreeRecord,
    | 'connected'
    | 'lastOutputAt'
    | 'preview'
    | 'tabId'
    | 'paneKey'
    | 'spawnPaneKey'
    | 'surfaceRecordedAtGraphSequence'
    | 'title'
    | 'connectionId'
    | 'runtimeSessionOwned'
    | 'isWsl'
    | 'wslDistro'
    | 'incarnationId'
    | 'agentSessionOwners'
    | 'worktreeInferredFromCwd'
  >
>

export function freshPtyWorktreeRecord(input: {
  ptyId: string
  worktreeId: string
  seed: PtyWorktreeRecordSeed
  titleObservedAt: number | null
  graphSequence: number
  currentWslDistro: string | undefined
}): { record: RuntimePtyWorktreeRecord; connectionId: string | null; wslDistro: string | null } {
  const { ptyId, worktreeId, seed, titleObservedAt, graphSequence, currentWslDistro } = input
  const connectionId = seed.connectionId ?? parseAppSshPtyId(ptyId)?.connectionId ?? null
  const worktreePath = splitWorktreeIdForFilesystem(worktreeId)?.worktreePath
  const fallbackWslDistro =
    process.platform === 'win32' && connectionId === null && worktreePath
      ? parseWslUncPath(worktreePath)?.distro
      : undefined
  const wslDistro =
    connectionId === null ? (seed.wslDistro ?? currentWslDistro ?? fallbackWslDistro ?? null) : null
  const record: RuntimePtyWorktreeRecord = {
    ptyId,
    incarnationId: seed.incarnationId ?? null,
    worktreeId,
    ...(seed.worktreeInferredFromCwd ? { worktreeInferredFromCwd: true } : {}),
    connectionId,
    runtimeSessionOwned: seed.runtimeSessionOwned ?? false,
    isWsl: seed.isWsl ?? null,
    wslDistro,
    ...(MIO_LAYOUT_OWNER_IS_MAIN
      ? {}
      : {
          tabId: seed.tabId ?? null,
          paneKey: seed.paneKey ?? null,
          // Graph silence cannot contradict a never-observed claim, especially headless; the next statement decides.
          surfaceRecordedAtGraphSequence: Math.max(
            graphSequence,
            seed.surfaceRecordedAtGraphSequence ?? graphSequence
          )
        }),
    ...(seed.spawnPaneKey ? { spawnPaneKey: seed.spawnPaneKey } : {}),
    launchConfig: null,
    launchToken: null,
    launchIncarnationId: null,
    launchAgent: null,
    launchCommandAgent: null,
    agentSessionOwners: (seed.agentSessionOwners ?? []).map(cloneAgentSessionOwnerBinding),
    foregroundAgent: null,
    connected: seed.connected ?? true,
    disconnectedAt: seed.connected === false ? Date.now() : null,
    lastExitCode: null,
    lastExitCause: null,
    lastAgentStatus: null,
    lastAgentStatusObservedLive: false,
    lastAgentStatusStartedAtEpochMs: null,
    lastAgentStatusRichInvalidatedAtEpochMs: null,
    lastOscTitle: null,
    lastOscTitleAt: null,
    lastOscTitleEpochMs: null,
    managementTitle: null,
    managementTitleAt: null,
    controllerTitle: null,
    title: seed.title || null,
    titleUpdatedAt: titleObservedAt,
    titleObservedAtEpochMs: titleObservedAt !== null ? Date.now() : null,
    lastOutputAt: seed.lastOutputAt ?? null,
    tailBuffer: [],
    tailTranscriptBuffer: [],
    tailTranscriptChars: 0,
    tailPartialLine: '',
    tailPendingAnsi: '',
    tailRedrawCursor: null,
    tailTruncated: false,
    tailLinesTotal: 0,
    preview: seed.preview ?? '',
    waitBlockedAt: null
  }
  return { record, connectionId, wslDistro }
}
