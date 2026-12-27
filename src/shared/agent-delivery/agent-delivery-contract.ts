import type { ExecutionHostId } from '../execution-host/execution-host'

export const AGENT_DELIVERY_STATES = [
  'not-checked',
  'validation-pending',
  'validation-failed',
  'delivered',
  'unverifiable'
] as const

export type AgentDeliveryState = (typeof AGENT_DELIVERY_STATES)[number]

export const DELIVERY_EVIDENCE_KINDS = ['file', 'test', 'diff', 'command', 'review'] as const

export type DeliveryEvidenceKind = (typeof DELIVERY_EVIDENCE_KINDS)[number]

export type DeliveryEvidence = {
  id: string
  kind: DeliveryEvidenceKind
  passed: boolean
  observedAt: number
  summary: string
  executionHostId?: ExecutionHostId
}

export type AgentDeliveryProjection = {
  state: AgentDeliveryState
  evidence: DeliveryEvidence[]
  checkedAt?: number
  retryCount?: number
}

export function deliveryWasAccepted(delivery: AgentDeliveryProjection | undefined): boolean {
  return delivery?.state === 'delivered' && delivery.evidence.some((evidence) => evidence.passed)
}
