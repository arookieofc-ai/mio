import type { SettingsHostScope } from '../../settings/host-scope/settings-host-scope'
import type { HostSettingsReply } from '../../settings/host-scope/use-host-setting'
import {
  hostAcceptsIntegrationWrite,
  type HostOwnedIntegration
} from '../../../../../shared/settings/host-owned-integrations'

// Stands in for the picked host while the default host owns the card: nothing is read for it.
export const NO_PICKED_HOST: SettingsHostScope = { target: { kind: 'local' }, available: false }

// Stable selectors let cards share the same settings read.
const READ_INTEGRATION_WRITES: Record<
  HostOwnedIntegration,
  (settings: HostSettingsReply) => boolean
> = {
  linear: (settings) => hostAcceptsIntegrationWrite(settings, 'linear'),
  jira: (settings) => hostAcceptsIntegrationWrite(settings, 'jira'),
  bitbucket: (settings) => hostAcceptsIntegrationWrite(settings, 'bitbucket')
}
const NO_WRITE_GATE = (): boolean => true

export function integrationWriteCapability(integration?: HostOwnedIntegration) {
  return integration ? READ_INTEGRATION_WRITES[integration] : NO_WRITE_GATE
}
