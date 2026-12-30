import { join } from 'node:path'
import {
  getEndpointFileName,
  writeEndpointFile
} from '../../../shared/agent-hook-listener/transport/endpoint-publication'
import {
  MIO_HOOK_PROTOCOL_VERSION,
  MIO_HOOK_RAW_JSON_TRANSPORT
} from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { AgentHookServerIngestRemote } from './server-ingest-remote'

export abstract class AgentHookServerRuntimeEnv extends AgentHookServerIngestRemote {
  buildPtyEnv(awaitingHookDecision = false): Record<string, string> {
    if ((!this.statusHooksEnabled && !awaitingHookDecision) || this.port <= 0 || !this.token) {
      return {}
    }
    const env: Record<string, string> = {
      MIO_AGENT_HOOK_PORT: String(this.port),
      MIO_AGENT_HOOK_TOKEN: this.token,
      MIO_AGENT_HOOK_ENV: this.env,
      MIO_AGENT_HOOK_VERSION: MIO_HOOK_PROTOCOL_VERSION,
      MIO_AGENT_HOOK_OPENCODE_TUI: '1',
      MIO_AGENT_HOOK_TRANSPORT: MIO_HOOK_RAW_JSON_TRANSPORT
    }
    // Hooks read the endpoint on invocation; dev instances must not steal each other's hooks.
    if (this.endpointFileWritten && this.endpointFilePathCache) {
      env.MIO_AGENT_HOOK_ENDPOINT = this.endpointFilePathCache
    }
    return env
  }

  get endpointFilePath(): string | null {
    return this.endpointFilePathCache
  }

  get lastStatusPath(): string | null {
    return this.lastStatusFilePath
  }

  protected async maybeWriteEndpointFile(): Promise<void> {
    if (!this.endpointDir || !this.endpointFilePathCache) {
      return
    }
    const port = this.port
    const token = this.token
    this.endpointFileWritten = false
    const ok = await writeEndpointFile(this.endpointDir, this.endpointFilePathCache, {
      port,
      token,
      env: this.env,
      version: MIO_HOOK_PROTOCOL_VERSION,
      openCodeTui: true,
      transport: MIO_HOOK_RAW_JSON_TRANSPORT
    })
    if (this.port === port && this.token === token) {
      this.endpointFileWritten = ok
    }
  }

  protected configureEndpointPaths(userDataPath: string, endpointNamespace?: string): void {
    // Dev endpoints are per instance; packaged endpoints stay stable for PTY reconnect.
    this.endpointDir = endpointNamespace
      ? join(userDataPath, 'agent-hooks', endpointNamespace)
      : join(userDataPath, 'agent-hooks')
    this.endpointFilePathCache = join(this.endpointDir, getEndpointFileName())
    this.setStatusFilePath(join(this.endpointDir, 'last-status.json'))
  }
}
