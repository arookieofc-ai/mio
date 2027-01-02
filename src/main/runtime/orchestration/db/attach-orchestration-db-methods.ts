import { attachCrewMutationNotifications } from '../crew/crew-mutation-notifications'
import { attemptObservationStoreMethods } from './attempt-observation-store'
import { botRequestStoreMethods } from './bot-requests/bot-request-store'
import { botConversationActsForMethods } from './bot-requests/bot-conversation-acts-for-store'
import { botRunResendMethods } from './bot-requests/bot-run-resend-store'
import { botRequestOutcomeMethods } from './bot-requests/bot-request-outcomes'
import { coordinatorRunStoreMethods } from './coordinator-runs/coordinator-run-store'
import { decisionGateStoreMethods } from './decision-gates/decision-gate-store'
import { dispatchCompletionMethods } from './dispatch-context/dispatch-completion'
import { dispatchContextStoreMethods } from './dispatch-context/dispatch-context-store'
import { dispatchProgressMethods } from './dispatch-context/dispatch-progress'
import { dispatchLinksByIdMethods } from './dispatch-context/dispatch-links-by-id'
import { sessionPartyRowsMethods } from './worker-terminal/session-party-rows'
import { dispatchLookupMethods } from './dispatch-context/dispatch-lookup'
import { dispatchDepthMethods } from './dispatch-depth'
import { workerReportSettlementMethods } from './dispatch-context/worker-report-settlement'
import { federationRelayAckMethods } from './federation/federation-relay-ack'
import { legacyRemoteDbMethods } from '../legacy-remote/legacy-remote-db-methods'
import { legacyRemoteHomeDbMethods } from '../legacy-remote-home/legacy-remote-home-db-methods'
import { peerMailStoreMethods } from './federation/peer-mail-store'
import { peerRunStoreMethods } from './peer-runs/peer-run-store'
import { legacyAskOperationMethods } from './legacy/legacy-ask-operation'
import { legacyCompatibilityCandidatesMethods } from './legacy/legacy-compatibility-candidates'
import { legacyCompatibilityPrincipalsMethods } from './legacy/legacy-compatibility-principals'
import { legacyLifecycleOperationMethods } from './legacy/legacy-lifecycle-operation'
import { legacyMailAcknowledgeMethods } from './legacy/legacy-mail-acknowledge'
import { legacyQuestionAcknowledgeMethods } from './legacy/legacy-question-acknowledge'
import { legacyQuestionLookupMethods } from './legacy/legacy-question-lookup'
import { legacyRecoveryCohortMethods } from './legacy/legacy-recovery-cohort'
import { legacyReplyOperationMethods } from './legacy/legacy-reply-operation'
import { legacyWorkerCompletionMethods } from './legacy/legacy-worker-completion'
import { directMailboxRoutingMethods } from './messages/direct-mailbox-routing'
import { foreignDirectMailboxRoutingMethods } from './messages/foreign-direct-mailbox-routing'
import { mailboxPointerEnterStateMethods } from './messages/mailbox-pointer-enter-state'
import { messageInboxMethods } from './messages/message-inbox'
import { messageInsertMethods } from './messages/message-insert'
import { roleMailboxDeliveryMethods } from './messages/role-mailbox-delivery'
import { structuredMailSendStoreMethods } from './messages/structured-mail-send-store'
import { mutationReceiptStoreMethods } from './mutation-receipts/mutation-receipt-store'
import { lifecycleTransitionMethods } from './lifecycle-transition'
import { questionThreadsMethods } from './questions/question-threads'
import { orchestrationResetMethods } from './reset/orchestration-reset'
import { runBindingMethods } from './runs/run-binding'
import { runCoordinatorMailRoutingMethods } from './runs/run-coordinator-mail-routing'
import { runCreateMethods } from './runs/run-create'
import { runDeliveryMethods } from './runs/run-delivery'
import { runLookupMethods } from './runs/run-lookup'
import { legacyCoordinatorMailTakeoverMethods } from './runs/legacy-coordinator-mail-takeover'
import { adoptLegacyRunMethods } from './schema/adopt-legacy-run'
import { backfillLegacyQuestionThreadsMethods } from './schema/backfill-legacy-question-threads'
import { createTablesMethods } from './schema/create-tables'
import { migrateLegacyContractStorageMethods } from './schema/migrate-legacy-contract-storage'
import { schemaMigrateMethods } from './schema/migrate'
import { schemaColumnProbesMethods } from './schema/schema-column-probes'
import { taskStoreMethods } from './tasks/task-store'
import { taskStatusTransitionMethods } from './tasks/task-status-transition'
import { workerDispatchAbandonMethods } from './worker-dispatch/worker-dispatch-abandon'
import { workerDispatchAuthorityMethods } from './worker-dispatch/worker-dispatch-authority'
import { workerDispatchOutcomeMethods } from './worker-dispatch/worker-dispatch-outcome'
import { workerDispatchStageMethods } from './worker-dispatch/worker-dispatch-stage'
import { workerDispatchStartMethods } from './worker-dispatch/worker-dispatch-start'
import { workerDispatchStopMethods } from './worker-dispatch/worker-dispatch-stop'
import { workerTerminalRecoveryMethods } from './worker-dispatch/worker-terminal-recovery'
import { workerTerminalArchiveMethods } from './worker-terminal/worker-terminal-archive'
import { workerTerminalAutoReleaseMethods } from './worker-terminal/worker-terminal-auto-release'
import { workerTerminalListingMethods } from './worker-terminal/worker-terminal-listing'
import { workerTerminalReleaseMethods } from './worker-terminal/worker-terminal-release'
import { workerTerminalResourceStoreMethods } from './worker-terminal/worker-terminal-resource-store'
import { mailWakeAttemptStoreMethods } from './messages/mail-wake-attempt-store'
import { workerTerminalTransferMethods } from './worker-terminal/worker-terminal-transfer'

export function attachOrchestrationDbMethods(ctor: { prototype: object }) {
  const prototype = Object.assign(ctor.prototype, {
    ...attemptObservationStoreMethods(),
    ...botRequestStoreMethods,
    ...botConversationActsForMethods(),
    ...botRunResendMethods(),
    ...mailWakeAttemptStoreMethods,
    ...botRequestOutcomeMethods,
    ...createTablesMethods(),
    ...schemaMigrateMethods(),
    ...schemaColumnProbesMethods,
    ...migrateLegacyContractStorageMethods,
    ...backfillLegacyQuestionThreadsMethods(),
    ...adoptLegacyRunMethods(),
    ...mutationReceiptStoreMethods,
    ...lifecycleTransitionMethods(),
    ...legacyCompatibilityPrincipalsMethods,
    ...legacyCompatibilityCandidatesMethods,
    ...legacyWorkerCompletionMethods,
    ...legacyRecoveryCohortMethods(),
    ...legacyMailAcknowledgeMethods(),
    ...legacyQuestionAcknowledgeMethods(),
    ...legacyLifecycleOperationMethods(),
    ...legacyAskOperationMethods(),
    ...legacyQuestionLookupMethods(),
    ...legacyReplyOperationMethods,
    ...runCreateMethods(),
    ...runBindingMethods(),
    ...runLookupMethods,
    ...runCoordinatorMailRoutingMethods,
    ...legacyCoordinatorMailTakeoverMethods(),
    ...runDeliveryMethods,
    ...messageInsertMethods,
    ...roleMailboxDeliveryMethods,
    ...structuredMailSendStoreMethods,
    ...messageInboxMethods,
    ...mailboxPointerEnterStateMethods,
    ...directMailboxRoutingMethods,
    ...foreignDirectMailboxRoutingMethods,
    ...questionThreadsMethods,
    ...taskStoreMethods,
    ...taskStatusTransitionMethods(),
    ...workerDispatchStartMethods(),
    ...workerDispatchStageMethods(),
    ...workerDispatchAuthorityMethods(),
    ...workerDispatchOutcomeMethods,
    ...workerTerminalRecoveryMethods(),
    ...workerDispatchStopMethods,
    ...workerDispatchAbandonMethods(),
    ...legacyRemoteHomeDbMethods(),
    ...legacyRemoteDbMethods(),
    ...federationRelayAckMethods(),
    ...peerMailStoreMethods,
    ...peerRunStoreMethods,
    ...workerTerminalResourceStoreMethods,
    ...workerTerminalTransferMethods,
    ...workerTerminalReleaseMethods,
    ...workerTerminalArchiveMethods,
    ...workerTerminalAutoReleaseMethods,
    ...workerTerminalListingMethods,
    ...dispatchContextStoreMethods,
    ...dispatchLinksByIdMethods(),
    ...sessionPartyRowsMethods(),
    ...dispatchLookupMethods,
    ...dispatchDepthMethods,
    ...dispatchCompletionMethods,
    ...dispatchProgressMethods(),
    ...workerReportSettlementMethods,
    ...decisionGateStoreMethods,
    ...coordinatorRunStoreMethods,
    ...orchestrationResetMethods
  })
  attachCrewMutationNotifications(ctor)
  return prototype
}
