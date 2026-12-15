import type { RuntimeTerminalCreate } from '../../../../shared/terminal/runtime/runtime-terminal-create-contract'
import type { RuntimeTerminalPresentation } from '../../../../shared/terminal/runtime/runtime-terminal-contracts'
import type { RuntimePtyController } from '../lifecycle/runtime-pty-controller-contract'
import type { RuntimePtyWorktreeRecord } from '../records/runtime-terminal-state-records'
import type { TerminalCreateOptions } from './terminal-create-options'
import { revealCreatedTerminal } from './terminal-create-reveal'
import { terminalLaunchPublicFacts } from './terminal-launch-result'

type TerminalSpawnResult = Awaited<ReturnType<NonNullable<RuntimePtyController['spawn']>>>

type ResolvedTerminalLaunch = {
  adoptedStablePane: boolean
  effectiveTitle: string | null | undefined
  effectiveViewMode: TerminalCreateOptions['viewMode']
}

export async function completeCreatedTerminal(args: {
  notifier: Parameters<typeof revealCreatedTerminal>[0]['notifier']
  workspace: Parameters<typeof revealCreatedTerminal>[0]['workspace']
  result: TerminalSpawnResult
  launch: ResolvedTerminalLaunch
  pty: RuntimePtyWorktreeRecord | null
  handle: string
  savedStartupCwd: string
  tabId: string
  leafId: string
  paneKey: string
  launchOpts: TerminalCreateOptions
  effectiveLaunchConfig: TerminalCreateOptions['launchConfig']
  launchToken: string | undefined
  presentation: RuntimeTerminalPresentation | undefined
  opts: TerminalCreateOptions
  executionHost: Pick<RuntimeTerminalCreate, 'executionHostId' | 'hostPlatform' | 'incarnationId'>
}): Promise<RuntimeTerminalCreate> {
  const reveal = revealCreatedTerminal({
    notifier: args.notifier,
    workspace: args.workspace,
    ptyId: args.result.id,
    handle: args.handle,
    cwd: args.savedStartupCwd,
    launchOpts: {
      ...args.launchOpts,
      title: args.launch.effectiveTitle?.trim() || args.pty?.title || undefined,
      launchAgent: args.pty?.launchAgent ?? undefined,
      viewMode: args.launch.effectiveViewMode
    },
    effectiveLaunchConfig: args.pty?.launchConfig ?? undefined,
    launchToken: args.pty?.launchToken ?? undefined,
    adoptedStablePane: args.launch.adoptedStablePane,
    presentation: args.presentation,
    opts: args.opts,
    tabId: args.tabId,
    leafId: args.leafId
  })
  const { surface, warning } = reveal instanceof Promise ? await reveal : reveal
  return {
    ...terminalLaunchPublicFacts(args.result, args.launch.adoptedStablePane, args.pty),
    handle: args.handle,
    savedStartupCwd: args.savedStartupCwd,
    tabId: args.tabId,
    paneKey: args.paneKey,
    ptyId: args.result.id,
    worktreeId: args.workspace.id,
    title: args.launch.effectiveTitle?.trim() || args.pty?.title || null,
    ...args.executionHost,
    surface,
    ...(args.result.startupCwdFallback
      ? { startupCwdFallback: args.result.startupCwdFallback }
      : {}),
    ...(warning ? { warning } : {})
  }
}
