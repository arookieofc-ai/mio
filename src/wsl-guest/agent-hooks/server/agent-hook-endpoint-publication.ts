import {
  MIO_HOOK_PROTOCOL_VERSION,
  MIO_HOOK_RAW_JSON_TRANSPORT
} from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { writeEndpointFile } from '../../../shared/agent-hook-listener/transport/endpoint-publication'

export type RelayHookEndpointState = {
  port: number
  token: string
  env: string
  endpointDir: string
  endpointFilePath: string
}

export async function publishRelayHookEndpointFile(
  state: RelayHookEndpointState
): Promise<boolean> {
  if (state.port <= 0 || !state.token) {
    return false
  }
  const written = await writeEndpointFile(state.endpointDir, state.endpointFilePath, {
    port: state.port,
    token: state.token,
    env: state.env,
    version: MIO_HOOK_PROTOCOL_VERSION,
    openCodeTui: true,
    transport: MIO_HOOK_RAW_JSON_TRANSPORT
  })
  return written
}
