// The DB layer's only way into this folder; keep it free of rpc and runtime imports.
import { federatedDispatchObservationFenceMethods } from './federated-dispatch-observation-fence'
import { federationRelayEnqueueMethods } from './federation-relay-enqueue'
import { federationRelayItemMethods } from './federation-relay-item'
import { federationRelayReportAcknowledgmentMethods } from './federation-relay-report-acknowledgment'
import { remoteDispatchAttachmentAuthorityMethods } from './remote-dispatch-attachment-authority'
import { remoteDispatchAttachmentCreateMethods } from './remote-dispatch-attachment-create'
import { remoteDispatchAttachmentReleaseMethods } from './remote-dispatch-attachment-release'
import { remoteDispatchAttachmentStopMethods } from './remote-dispatch-attachment-stop'
import { remoteQuestionStoreMethods } from './remote-question-store'

export function legacyRemoteDbMethods() {
  return {
    ...federatedDispatchObservationFenceMethods,
    ...remoteDispatchAttachmentCreateMethods,
    ...remoteDispatchAttachmentAuthorityMethods,
    ...remoteDispatchAttachmentReleaseMethods(),
    ...remoteDispatchAttachmentStopMethods,
    ...federationRelayEnqueueMethods(),
    ...remoteQuestionStoreMethods,
    ...federationRelayItemMethods(),
    ...federationRelayReportAcknowledgmentMethods
  }
}

export type LegacyRemoteDbMethods = ReturnType<typeof legacyRemoteDbMethods>
