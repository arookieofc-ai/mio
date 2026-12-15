import { useAppStore } from '@/store/index'
import { ensureWorktreeHasInitialTerminal } from '@/lib/workspace/activation/initial-surface/worktree-initial-terminal-seeding'
import { ensureWebRuntimeWorktreeTerminalAfterWake } from '@/runtime/hosted-terminals/restoration/web-runtime-worktree-terminal-after-wake'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { WorktreeDefaultTabsLaunch } from '../../../../../shared/worktree/creation/launch-types'
import type { CreatedWorktreeResult } from '@/store/slices/worktrees/create/worktree-create-payload'
import type { WorktreeCreationRequest } from '@/lib/workspace/creation/pending-worktree-creation'
import type { windowStartupAfterCreate } from './worktree-creation-host-agent-launch'

/** Activation can publish then throw; only seeded/stamped startup tabs prove primary ownership, never default order. */
export function recoverWorktreeCreationActivation(args: {
  worktreeId: string
  request: WorktreeCreationRequest
  result: CreatedWorktreeResult
  windowStartup: ReturnType<typeof windowStartupAfterCreate>
  defaultTabs: WorktreeDefaultTabsLaunch | undefined
  backendSpawned: boolean
  executionHostId: ExecutionHostId | null | undefined
  primaryTabId: string | null
  error: unknown
}): string | null {
  const {
    worktreeId,
    request,
    result,
    windowStartup,
    defaultTabs,
    backendSpawned,
    executionHostId,
    error
  } = args
  let primaryTabId = args.primaryTabId
  const startupOpt = windowStartup.startup
  const onCreationHost = executionHostId ? { executionHostId } : {}
  console.error('worktree create: activate-and-reveal failed', worktreeId, error)
  const existingTabs = useAppStore.getState().tabsByWorktree[worktreeId] ?? []
  const launchAgent = startupOpt?.launchAgent ?? request.agent
  const verifiedLaunchTabId =
    result.startupTerminal?.tabId ??
    (launchAgent ? existingTabs.find((tab) => tab.launchAgent === launchAgent)?.id : undefined)
  if (verifiedLaunchTabId && !primaryTabId) {
    primaryTabId = verifiedLaunchTabId
  } else if (!primaryTabId && (existingTabs.length === 0 || startupOpt)) {
    try {
      primaryTabId = ensureWorktreeHasInitialTerminal(
        useAppStore.getState(),
        worktreeId,
        startupOpt,
        result.setup,
        request.issueCommand,
        defaultTabs,
        { ...onCreationHost, ...windowStartup.terminalOptions }
      )
    } catch (recoveryError) {
      console.error('worktree create: recovery seed failed', worktreeId, recoveryError)
    }
  }
  if (!backendSpawned) {
    try {
      ensureWebRuntimeWorktreeTerminalAfterWake(worktreeId, {
        startup: startupOpt,
        agent: windowStartup.agent,
        unknownHostCountIsEmpty: true
      })
    } catch (recoveryError) {
      console.error('worktree create: after-wake recovery failed', worktreeId, recoveryError)
    }
  }
  return primaryTabId
}
