import type { AgentHookNotice } from '../../../../shared/agent-hook-listener/configuration/agent-hook-notice'
import type { RuntimeNotifier } from './runtime-notifier-contract'
import { MioRuntimeWithPtyController } from '../../terminal/lifecycle/mio-runtime-pty-controller'

export abstract class RuntimeNotifierBinding extends MioRuntimeWithPtyController {
  setNotifier(notifier: RuntimeNotifier | null): void {
    this.notifier = notifier
    if (notifier) {
      this.repositoryForkBackfill.start()
      queueMicrotask(() => this.retrySleptMailboxWakes())
    }
  }

  /** The CLI hooks notice, for the window showing this terminal. */
  sendAgentHookNotice = (ptyId: string, notice: AgentHookNotice): void => {
    this.emitClientEvent({ type: 'agentHookNotice', ptyId, notice })
  }

  protected countTerminalSideEffectConsumingClientEventListeners(): number {
    return this.clientEvents.countTerminalSideEffectConsumers()
  }
}
