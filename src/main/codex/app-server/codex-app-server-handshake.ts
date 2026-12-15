import type { CodexAppServerConnection } from './codex-app-server-connection-types'
import {
  CodexAppServerTimeoutError,
  CodexAppServerUnsupportedError
} from './codex-app-server-request-error'

export function isCodexHandshakeRequestError(error: unknown): boolean {
  return (
    error instanceof CodexAppServerUnsupportedError || error instanceof CodexAppServerTimeoutError
  )
}

/** The caller owns the bound; null leaves cancellation to its startup signal. */
export async function initializeCodexAppServerConnection(
  connection: CodexAppServerConnection,
  timeoutMs: number | null
): Promise<unknown> {
  const result = await connection.request(
    'initialize',
    {
      clientInfo: { name: 'mio_desktop', title: 'Mio', version: '0.0.0' },
      capabilities: {
        experimentalApi: true,
        requestAttestation: false,
        mcpServerOpenaiFormElicitation: false,
        // Lets a user thread in Full Access show an MCP server's form instead of Codex declining it.
        extensions: { 'openai/standard-form-input': {} }
      }
    },
    { timeoutMs }
  )
  connection.notify('initialized')
  return result
}
