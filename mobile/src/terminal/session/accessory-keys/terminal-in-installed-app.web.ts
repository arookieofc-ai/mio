import { usePageBridgeClientIfPresent } from '../../../transport/connection/client-context.web'

export function useTerminalInInstalledApp(): boolean {
  return usePageBridgeClientIfPresent() !== null
}
