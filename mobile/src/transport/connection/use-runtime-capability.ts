import { useEffect, useState } from 'react'
import type { RpcClient } from '../rpc/rpc-client-contract'
import { startRuntimeCapabilityProbe } from './runtime-capability-probe'

/** Whether the connected host advertises `capability`; false until it says so. */
export function useRuntimeCapability(
  client: RpcClient | null,
  connected: boolean,
  capability: string
): boolean {
  const [probe, setProbe] = useState<{
    client: RpcClient
    capability: string
    supported: boolean
  } | null>(null)

  useEffect(() => {
    if (!client || !connected) {
      return
    }
    return startRuntimeCapabilityProbe(client, (capabilities) => {
      setProbe({ client, capability, supported: capabilities.includes(capability) })
    })
  }, [client, connected, capability])

  return (
    connected &&
    probe !== null &&
    probe.client === client &&
    probe.capability === capability &&
    probe.supported
  )
}
