import type { MiodAgentAwakeService } from '../../miod/miod-agent-awake'
import { MioRuntimeWithTerminalWorkerRestartResume } from './mio-runtime-terminal-worker-restart-resume'

/** Holds the miod keep-awake verdict; the Tauri shell owns and reports the OS blocker. */
export abstract class MioRuntimeWithAgentAwake extends MioRuntimeWithTerminalWorkerRestartResume {
  private agentAwakeService: MiodAgentAwakeService | null = null

  attachAgentAwakeService(service: MiodAgentAwakeService): () => void {
    this.agentAwakeService = service
    return () => {
      if (this.agentAwakeService === service) {
        this.agentAwakeService = null
      }
    }
  }

  requireAgentAwakeService(): MiodAgentAwakeService {
    if (!this.agentAwakeService) {
      throw new Error('agentAwake service is not attached')
    }
    return this.agentAwakeService
  }
}
