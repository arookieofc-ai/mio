// APNs nests custom fields under mio; FCM data is flat/string-valued. Read both and coerce numeric fields.
export type MioPushPayload = {
  readonly kind?: 'alert' | 'dismiss'
  readonly hostFingerprint: string
  readonly notificationId?: string
  readonly notificationSeq?: number
  readonly notificationEpoch?: string
  readonly paneKey?: string
  readonly worktreeId?: string
  readonly executionHost?: string
  readonly source?: string
  readonly agentState?: string
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function readSeq(value: unknown): number | undefined {
  const raw = typeof value === 'number' ? value : Number(readString(value))
  return Number.isFinite(raw) ? raw : undefined
}

export function readMioPushPayload(data: unknown): MioPushPayload | null {
  if (!data || typeof data !== 'object') {
    return null
  }
  const nested = 'mio' in data ? data.mio : undefined
  const source = nested && typeof nested === 'object' ? nested : data
  const record = new Map<string, unknown>(Object.entries(source))
  // Push and socket alerts use the same paired-host identity.
  const hostFingerprint = readString(record.get('hostFingerprint'))
  if (!hostFingerprint) {
    return null
  }
  const kind = record.get('kind')
  return {
    hostFingerprint,
    ...(kind === 'dismiss' || kind === 'alert' ? { kind } : {}),
    notificationId: readString(record.get('notificationId')),
    notificationSeq: readSeq(record.get('notificationSeq')),
    notificationEpoch: readString(record.get('notificationEpoch')),
    paneKey: readString(record.get('paneKey')),
    worktreeId: readString(record.get('worktreeId')),
    executionHost: readString(record.get('executionHost')),
    source: readString(record.get('source')),
    agentState: readString(record.get('agentState'))
  }
}
