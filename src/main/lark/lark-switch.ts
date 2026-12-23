// Feishu/Lark is on by default, signed in or not. Mio Cloud can still turn it off for an account
// by sending the flag as false, so the connector can be switched off without a release.
import { MIO_CLOUD_LARK_CONNECTOR_FLAG } from '../../shared/mio-profiles/mio-cloud-capabilities'
import {
  isActiveCloudFlagOff,
  onTeamCapabilitiesInvalidated
} from '../mio-profiles/cloud-auth/active-team-capabilities'

export function larkConnectorOn(): boolean {
  return !isActiveCloudFlagOff(MIO_CLOUD_LARK_CONNECTOR_FLAG)
}

export function onLarkConnectorSwitched(listener: (on: boolean) => void): () => void {
  let on = larkConnectorOn()
  return onTeamCapabilitiesInvalidated(() => {
    const next = larkConnectorOn()
    if (next !== on) {
      on = next
      listener(on)
    }
  })
}
