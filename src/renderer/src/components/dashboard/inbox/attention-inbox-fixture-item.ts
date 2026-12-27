import { createAttentionEvent } from '../../../../../shared/attention/attention-event-contract'
import { workstreamIdFromRef } from '../../../../../shared/workstream/workstream-contract'
import type { AttentionInboxItem } from './attention-inbox-projection'

export type AttentionInboxItemFixture = Omit<AttentionInboxItem, 'attentionEvent'>

export function makeAttentionInboxFixtureItem(
  values: AttentionInboxItemFixture
): AttentionInboxItem {
  const attentionEvent = createAttentionEvent({
    source: 'agent-turn',
    sourceId: values.paneKey,
    sourceRevision: String(values.timestamp),
    dedupeKey: values.id,
    workstreamId: workstreamIdFromRef({
      paneKey: values.paneKey,
      sessionId: values.paneKey,
      executionHostId: values.executionHostId
    }),
    state: values.status,
    requiresAction: values.status === 'needs-you' || values.status === 'failed',
    occurredAt: values.timestamp,
    updatedAt: values.timestamp,
    ...(values.executionHostId ? { executionHostId: values.executionHostId } : {}),
    sessionId: values.paneKey
  })
  return { ...values, attentionEvent }
}
