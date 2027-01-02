export function isTerminalSubscribedResult(
  value: unknown
): value is { type: 'subscribed'; streamId: number } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'subscribed' &&
    'streamId' in value &&
    typeof value.streamId === 'number'
  )
}

export function isStreamingSubscriptionReadyResult(
  value: unknown
): value is { type: 'ready'; subscriptionId: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'ready' &&
    'subscriptionId' in value &&
    typeof value.subscriptionId === 'string'
  )
}

export function isStreamEndResult(value: unknown): value is { type: 'end' } {
  return typeof value === 'object' && value !== null && 'type' in value && value.type === 'end'
}

export function isSnapshotResult(value: unknown): value is { type: 'snapshot' } {
  return typeof value === 'object' && value !== null && 'type' in value && value.type === 'snapshot'
}
