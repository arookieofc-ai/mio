import { isRemoteRuntimePtyId } from '../../../../shared/remote-runtime/remote-runtime-pty-id'
import {
  normalizeAgentProviderSession,
  type AgentProviderSessionMetadata
} from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import { resolveClaudePaneFolder } from '../../../../shared/agent-accounts/claude/claude-pane-account-folder'
import { NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE } from '../../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import { getCodexPaneAccountAsync } from '../../../codex/configuration/homes/codex-pane-account-registry'
import { getSystemCodexHomePath } from '../../../codex/configuration/homes/codex-home-paths'
import { resolveTrustedCodexSessionResumeHome } from '../../../codex/history/resume/codex-session-resume-home'
import {
  agyTerminalAccount,
  agyTerminalIsForeign
} from '../../../antigravity/agy-terminal-authority'
import type { RuntimePtyWorktreeRecord } from '../../terminal/records/runtime-terminal-state-records'
import type { RuntimePtyController } from '../../terminal/lifecycle/runtime-pty-controller-contract'
import type { RuntimeAccountController } from '../../agent-session/environment/runtime-account-controller'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { MioRuntimeService } from '../../mio-runtime'
import type { TerminalPromptRuntime } from '../../rpc/methods/agent-launch/agent-launch-terminal-prompt'
import { deliverTerminalAgentLaunchPrompt } from '../../rpc/methods/agent-launch/agent-launch-terminal-prompt'
import { terminalAccountDeps } from '../../terminal/recovery/terminal-account-roster'
import { TerminalUsageLimit } from '../../terminal/recovery/terminal-usage-limit'
import type { TerminalProvider } from '../../terminal/recovery/terminal-account-switch'
import { readAgentPaneForeground } from './agent-pane-foreground-read'

type TerminalUsageRuntime = Pick<
  MioRuntimeService,
  | 'agentTransitions'
  | 'restartAgentPaneInPlace'
  | 'capturePaneRestartWorker'
  | 'reconcileHydratedTerminalLimit'
  | 'terminalLimitMayContinue'
> &
  TerminalPromptRuntime

export type TerminalHost = {
  runtime: TerminalUsageRuntime
  accounts: RuntimeAccountController
  settings: () => ReturnType<RuntimeStore['getSettings']> | undefined
  controller: () => RuntimePtyController | null | undefined
  pane: (paneKey: string) => RuntimePtyWorktreeRecord | null | undefined
  handle: (ptyId: string) => string | undefined
  team: (handle: string) => boolean
  typedAt: (ptyId: string) => number | null
  canRestart: (pty: RuntimePtyWorktreeRecord) => boolean
  otherHolder: (
    agent: TerminalProvider,
    providerSession: AgentProviderSessionMetadata,
    paneKey: string
  ) => Promise<boolean>
  afterStop: (paneKey: string) => void
  forgetAgyLogin: () => void
}

async function terminalAccount(
  host: TerminalHost,
  provider: TerminalProvider,
  paneKey: string,
  ptyId: string,
  session: AgentProviderSessionMetadata
): Promise<string | null | undefined> {
  if (provider === 'antigravity') {
    return agyTerminalAccount(paneKey, ptyId, session.id)
  }
  const settings = host.settings()
  if (!settings || !session.transcriptPath) {
    return undefined
  }
  if (provider === 'codex') {
    const record = await getCodexPaneAccountAsync(ptyId)
    const expected = record?.accountId === null ? 'real-home' : 'account-home'
    return settings.codexShareHistoryAcrossAccounts !== false &&
      record?.selectionKey === 'host' &&
      record.homeRoute === expected
      ? record.accountId
      : undefined
  }
  const snapshot = host.accounts.getClaudeAccountsSnapshot()
  const folder = resolveClaudePaneFolder(
    session.transcriptPath,
    settings.claudeManagedAccounts ?? [],
    snapshot,
    process.platform
  )
  if (folder?.kind === 'account') {
    return folder.accountId
  }
  return folder?.kind === 'system-default' && snapshot.systemDefaultHome ? null : undefined
}

async function verifyOrigin(
  host: TerminalHost,
  provider: TerminalProvider,
  paneKey: string,
  account: string | null,
  session: AgentProviderSessionMetadata
): Promise<boolean> {
  if (provider === 'antigravity') {
    return !(await agyTerminalIsForeign(paneKey))
  }
  if (provider !== 'codex') {
    return true
  }
  const home =
    account === null
      ? getSystemCodexHomePath()
      : host.settings()?.codexManagedAccounts?.find((saved) => saved.id === account)
          ?.managedHomePath
  if (
    !home ||
    !session.transcriptPath?.toLowerCase().endsWith(`-${session.id.toLowerCase()}.jsonl`)
  ) {
    return false
  }
  return (
    (await resolveTrustedCodexSessionResumeHome({
      transcriptPath: session.transcriptPath,
      trustedCodexHomes: [home]
    })) === home
  )
}

function ownsTerminal(
  pty: RuntimePtyWorktreeRecord | null | undefined,
  worktreeId: string,
  agent: TerminalProvider
): pty is RuntimePtyWorktreeRecord {
  return (
    !!pty?.connected &&
    pty.worktreeId === worktreeId &&
    !pty.worktreeInferredFromCwd &&
    pty.connectionId === null &&
    !isRemoteRuntimePtyId(pty.ptyId) &&
    !pty.isWsl &&
    !pty.wslDistro &&
    pty.launchEvidence?.kind !== 'gone' &&
    (!pty.launchAgent || pty.launchAgent === agent) &&
    (!pty.foregroundAgent || pty.foregroundAgent === agent)
  )
}

export function watchTerminalUsageLimits(host: TerminalHost): void {
  const { runtime } = host
  const transitions = runtime.agentTransitions
  const enabled = () => host.settings()?.automaticAccountSwitching === true
  const canContinue = () =>
    enabled() && host.settings()?.nativeChatAutoContinueAfterUsageLimit === true
  const limits = new TerminalUsageLimit({
    ...terminalAccountDeps(host.accounts, host.settings, host.forgetAgyLogin),
    enabled,
    phase: (key) => transitions.phaseOf(key),
    read: (key) => transitions.latestRow(key),
    capture: async (agent, row, metadata, worktreeId) => {
      const session = normalizeAgentProviderSession(metadata)
      const { paneKey } = row
      const pty = host.pane(paneKey)
      if (
        !session ||
        !ownsTerminal(pty, worktreeId, agent) ||
        (row.worktreeId && row.worktreeId !== worktreeId) ||
        (row.launchToken && row.launchToken !== pty.launchToken) ||
        (pty.launchEvidence?.kind === 'held' &&
          (pty.launchEvidence.startedAt ?? 0) > row.mainAgent!.stateStartedAt)
      ) {
        return null
      }
      const { ptyId, incarnationId, launchToken } = pty
      const handle = host.handle(ptyId)
      if (row.terminalHandle && row.terminalHandle !== handle) {
        return null
      }
      const account = await terminalAccount(host, agent, paneKey, ptyId, session)
      if (account === undefined) {
        return null
      }
      const stillOwnsPane = () => {
        const current = host.pane(paneKey)
        return (
          ownsTerminal(current, worktreeId, agent) &&
          current.ptyId === ptyId &&
          current.incarnationId === incarnationId &&
          current.launchToken === launchToken &&
          host.handle(ptyId) === handle &&
          (!handle || !host.team(handle)) &&
          (host.typedAt(ptyId) ?? 0) < row.mainAgent!.stateStartedAt &&
          host.canRestart(current)
        )
      }
      const verify = async () =>
        stillOwnsPane() &&
        (await terminalAccount(host, agent, paneKey, ptyId, session)) === account &&
        (await verifyOrigin(host, agent, paneKey, account, session)) &&
        !(await host.otherHolder(agent, session, paneKey)) &&
        (await readAgentPaneForeground(host.controller(), ptyId, agent)) === true
      return {
        account,
        stillOwnsPane,
        verify,
        restart: async (guards) => {
          // Captured before the stop: the pane's worker dispatch is held for the resumed agent,
          // and its rebind verdict gates the continue prompt below.
          const worker = runtime.capturePaneRestartWorker({
            pty,
            paneKey,
            agent,
            session
          })
          const result = await runtime.restartAgentPaneInPlace(
            ptyId,
            { agent, providerSession: session },
            verify,
            {
              ...guards,
              afterStop: host.afterStop,
              worker,
              sameAccount: guards.beforeLaunch
            }
          )
          if (!result.ok || result.keptOldAccount || !canContinue() || !guards.beforeContinue()) {
            return
          }
          const terminal = result.terminal
          if (
            !terminal ||
            terminal.ptyId !== result.ptyId ||
            terminal.isReattach ||
            terminal.agentSessionDisposition === 'adopted' ||
            terminal.agentResumeUnavailable ||
            terminal.agentResumeRefused ||
            terminal.refusedResume ||
            terminal.startupCwdFallback ||
            terminal.launchAgent !== agent ||
            terminal.resumeProviderSession?.id !== session.id ||
            terminal.paneKey !== paneKey ||
            terminal.worktreeId !== worktreeId
          ) {
            return
          }
          // A held dispatch must rebind to the resumed agent before its continue prompt writes;
          // a lost or late verdict means the worker never resumes there.
          if (worker.workerBound !== undefined && !(await worker.workerBound)) {
            return
          }
          await deliverTerminalAgentLaunchPrompt({
            runtime,
            agent,
            handle: terminal.handle,
            freshLaunch: true,
            terminalCreation: terminal,
            text: NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE,
            assertBeforeWrite: (id) => {
              const replacement = host.pane(paneKey)
              const latest = transitions.latestRow(paneKey)
              if (
                !guards.beforeContinue() ||
                !canContinue() ||
                id !== result.ptyId ||
                !ownsTerminal(replacement, worktreeId, agent) ||
                replacement.ptyId !== id ||
                replacement.incarnationId !== (terminal.incarnationId ?? null) ||
                (terminal.launchToken && terminal.launchToken !== replacement.launchToken) ||
                host.handle(id) !== terminal.handle ||
                host.typedAt(id) !== null ||
                (latest &&
                  (latest.agentType !== agent ||
                    latest.structuredHost ||
                    latest.executionHost === 'shared' ||
                    (latest.providerSession && latest.providerSession.id !== session.id))) ||
                (agent === 'codex' && account !== guards.target) ||
                (agent === 'antigravity' &&
                  agyTerminalAccount(paneKey, id, session.id) !== guards.target)
              ) {
                throw new Error('terminal_switch_superseded')
              }
              // The held dispatch must still be this restart's on the resumed terminal.
              worker.assertPrompt()
            }
          })
        }
      }
    }
  })
  transitions.subscribe((change) => {
    try {
      void limits.observe(change)
    } catch (error) {
      console.warn('[runtime] Could not verify a limited terminal', error)
    }
  })
  runtime.reconcileHydratedTerminalLimit = (paneKey, worktreeId) => {
    void limits.reconcile(paneKey, worktreeId).catch((error: unknown) => {
      console.warn('[runtime] Could not verify a reattached limited terminal', error)
    })
  }
  runtime.terminalLimitMayContinue = (paneKey) => limits.mayContinue(paneKey)
}

export function watchRuntimeTerminalUsageLimits(
  runtime: TerminalUsageRuntime,
  host: Omit<TerminalHost, 'runtime'>
): void {
  watchTerminalUsageLimits({ runtime, ...host })
}
