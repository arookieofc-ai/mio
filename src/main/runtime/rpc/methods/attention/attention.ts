import { z } from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import {
  ATTENTION_EVENT_SOURCES,
  ATTENTION_EVENT_STATES,
  attentionEventId,
  type AttentionEvent
} from '../../../../../shared/attention/attention-event-contract'
import type { AttentionEventLedgerSnapshot } from '../../../../../shared/attention/attention-event-ledger'
import {
  AGENT_DELIVERY_STATES,
  DELIVERY_EVIDENCE_KINDS
} from '../../../../../shared/agent-delivery/agent-delivery-contract'
import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { defineMethod } from '../../core'

const AttentionId = lazyZodSchema(() => z.string().min(1).max(2048))

const ExecutionHost = lazyZodSchema(() =>
  z.custom<ExecutionHostId>(
    (value) => isExecutionHostId(value) && value.length <= 2048,
    'Invalid execution host ID'
  )
)

const DeliveryEvidence = lazyZodSchema(() =>
  z
    .object({
      id: AttentionId,
      kind: z.enum(DELIVERY_EVIDENCE_KINDS),
      passed: z.boolean(),
      observedAt: z.number().finite().nonnegative(),
      summary: z.string().max(4096),
      executionHostId: ExecutionHost.optional()
    })
    .strict()
)

const DeliveryProjection = lazyZodSchema(() =>
  z
    .object({
      state: z.enum(AGENT_DELIVERY_STATES),
      evidence: z.array(DeliveryEvidence).max(128),
      checkedAt: z.number().finite().nonnegative().optional(),
      retryCount: z.number().finite().nonnegative().optional()
    })
    .strict()
)

const AttentionEventParams = lazyZodSchema(() =>
  z
    .object({
      eventId: AttentionId,
      source: z.enum(ATTENTION_EVENT_SOURCES),
      sourceId: AttentionId,
      sourceRevision: AttentionId,
      dedupeKey: AttentionId,
      workstreamId: AttentionId,
      state: z.enum(ATTENTION_EVENT_STATES),
      requiresAction: z.boolean(),
      occurredAt: z.number().finite().nonnegative(),
      updatedAt: z.number().finite().nonnegative(),
      executionHostId: ExecutionHost.optional(),
      sessionId: AttentionId.optional(),
      runId: AttentionId.optional(),
      taskId: AttentionId.optional(),
      dispatchId: AttentionId.optional(),
      delivery: DeliveryProjection.optional()
    })
    .strict()
    .superRefine((event, ctx) => {
      const expectedEventId = attentionEventId({
        source: event.source,
        sourceId: event.sourceId,
        sourceRevision: event.sourceRevision,
        executionHostId: event.executionHostId
      })
      if (event.eventId !== expectedEventId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['eventId'],
          message: 'eventId does not match the event identity'
        })
      }
      if (event.updatedAt < event.occurredAt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['updatedAt'],
          message: 'updatedAt must be at least occurredAt'
        })
      }
    })
)

const AttentionIngestParams = lazyZodSchema(() =>
  z.object({ event: AttentionEventParams }).strict()
)

const AttentionAcknowledgeParams = lazyZodSchema(() =>
  z
    .object({
      dedupeKey: AttentionId,
      acknowledgedAt: z.number().finite().nonnegative(),
      sourceRevision: AttentionId.optional()
    })
    .strict()
)

const AttentionUnacknowledgeParams = lazyZodSchema(() =>
  z.object({ dedupeKey: AttentionId }).strict()
)

export const ATTENTION_METHODS = [
  defineMethod({
    name: 'attention.getSnapshot',
    permission: 'workspace',
    params: null,
    handler: async (_params, { runtime }): Promise<AttentionEventLedgerSnapshot> =>
      runtime.getAttentionEventLedger()
  }),
  defineMethod({
    name: 'attention.ingest',
    permission: 'workspace',
    params: AttentionIngestParams,
    handler: async ({ event }, { runtime }): Promise<AttentionEvent> =>
      runtime.ingestAttentionEvent(event)
  }),
  defineMethod({
    name: 'attention.acknowledge',
    permission: 'workspace',
    params: AttentionAcknowledgeParams,
    handler: async ({ dedupeKey, acknowledgedAt, sourceRevision }, { runtime }) =>
      runtime.acknowledgeAttentionEvent(dedupeKey, acknowledgedAt, sourceRevision)
  }),
  defineMethod({
    name: 'attention.unacknowledge',
    permission: 'workspace',
    params: AttentionUnacknowledgeParams,
    handler: async ({ dedupeKey }, { runtime }) => runtime.unacknowledgeAttentionEvent(dedupeKey)
  })
]

function isExecutionHostId(value: unknown): value is ExecutionHostId {
  return typeof value === 'string' && parseExecutionHostId(value) !== null
}
