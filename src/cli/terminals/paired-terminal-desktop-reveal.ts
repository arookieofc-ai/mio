import {
  parseRelayedWslHostEnvironmentId,
  toRelayedWslHostEnvironmentId
} from '../../shared/remote-runtime/relay/relayed-wsl-host-id'
import { toRuntimeExecutionHostId } from '../../shared/execution-host/execution-host'
import { isUnobservedTerminalExit } from '../../shared/terminal/pty/lifecycle/terminal-exit-cause'
import type { RuntimeTerminalShow } from '../../shared/terminal/runtime/runtime-terminal-contracts'
import type { RuntimeTerminalReveal } from '../../shared/workspace-layout/terminal-surfaces/terminal-pane-reveal'
import { RuntimeClient } from '../runtime/client'
import { resolveEnvironment } from '../runtime/pairing/environments'

type RevealTarget = Pick<RuntimeTerminalShow, 'worktreeId' | 'tabId'> & { leafId?: string | null }

export async function revealPairedTerminalOnLocalDesktop(
  client: RuntimeClient,
  handle: string | RevealTarget
): Promise<boolean> {
  if (!client.environmentSelector) {
    return false
  }
  const expiresAt = Date.now() + 5000
  try {
    const route = parseRelayedWslHostEnvironmentId(client.environmentSelector)
    const parent = await resolveEnvironment(
      client.userDataPath,
      route?.pairedEnvironmentId ?? client.environmentSelector
    )
    const environmentId = route
      ? toRelayedWslHostEnvironmentId({ ...route, pairedEnvironmentId: parent.id })
      : parent.id
    if (Date.now() >= expiresAt) {
      return false
    }
    let terminal: RevealTarget
    if (typeof handle === 'string') {
      const shown = (
        await client.call<{ terminal: RuntimeTerminalShow }>(
          'terminal.show',
          { terminal: handle },
          { timeoutMs: expiresAt - Date.now() }
        )
      ).result.terminal
      if (
        shown.orphaned ||
        (!shown.verdict &&
          !shown.connected &&
          shown.exitCause &&
          !isUnobservedTerminalExit(shown.exitCause))
      ) {
        return false
      }
      terminal = shown
    } else {
      terminal = handle
    }
    const remaining = expiresAt - Date.now()
    if (remaining <= 0 || !terminal.tabId) {
      return false
    }
    const desktop = new RuntimeClient(client.userDataPath, undefined, null, null)
    const revealed = await desktop.call<{ reveal: RuntimeTerminalReveal }>(
      'terminal.reveal',
      {
        worktreeId: terminal.worktreeId,
        tabId: terminal.tabId,
        leafId: terminal.leafId ?? undefined,
        executionHostId: toRuntimeExecutionHostId(environmentId),
        expiresAt
      },
      { timeoutMs: remaining }
    )
    return revealed.result.reveal.navigated
  } catch {
    return false
  }
}
