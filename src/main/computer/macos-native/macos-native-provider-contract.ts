import type net from 'node:net'
import type { ComputerProviderCapabilities } from '../../../shared/computer/computer-use-runtime-types'
import type { ComputerProviderResults } from '../computer-provider-requests'

export { computerActionCapabilityKey as macOSActionCapabilityKey } from '../../../shared/computer/computer-action-capability'
export type { ComputerActionCapabilityMethod as NativeActionMethod } from '../../../shared/computer/computer-action-capability'
export type {
  ComputerProviderResponse as NativeResponse,
  PendingComputerRequest as PendingNativeRequest
} from '../computer-provider-requests'

export type NativeMethod = 'handshake' | keyof ComputerProviderResults | 'terminate'

export const REQUIRED_MACOS_PROVIDER_PROTOCOL_VERSION = 1

export function assertMacOSProviderCapability(
  capabilities: ComputerProviderCapabilities | null,
  group: keyof ComputerProviderCapabilities['supports'],
  capability: string
): boolean {
  const groupCapabilities: Record<string, boolean> | undefined = capabilities?.supports[group]
  return groupCapabilities?.[capability] === true
}

export function writeNativeProviderLine(transport: net.Socket, line: string): Promise<void> {
  return new Promise((resolve, reject) => {
    transport.write(line, (error) => {
      if (error) {
        reject(error)
        return
      }
      resolve()
    })
  })
}
