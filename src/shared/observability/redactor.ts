import { redactString, type RedactorMode } from './redact-string'
import { shouldDropAttributeKey } from './redaction-attribute-policy'
import { isServerPathKey } from './server-path-redaction'

export { redactProviderTokens, redactString, type RedactorMode } from './redact-string'

/** Recurse through containers with cycle protection for error payloads. */
export function redactValue(
  value: unknown,
  mode: RedactorMode = 'client',
  seen = new WeakSet<object>()
): unknown {
  if (value === null || value === undefined) {
    return value
  }
  if (typeof value === 'string') {
    return redactString(value, mode)
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return value
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return '[Circular]'
    }
    seen.add(value)
    return value.map((entry) => redactValue(entry, mode, seen))
  }
  if (value instanceof Date) {
    return value
  }
  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[Circular]'
    }
    seen.add(value)
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // Parsed NDJSON may contain nested auth and identity fields outside attributes.
      if (shouldDropAttributeKey(k, mode)) {
        continue
      }
      out[k] =
        mode === 'server' && typeof v === 'string' && isServerPathKey(k)
          ? '[redacted:path]'
          : redactValue(v, mode, seen)
    }
    return out
  }
  return `[unsupported:${typeof value}]`
}

export function redactAttributes(
  attrs: Readonly<Record<string, unknown>>,
  mode: RedactorMode = 'client'
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(attrs)) {
    if (shouldDropAttributeKey(k, mode)) {
      continue
    }
    out[k] =
      mode === 'server' && typeof v === 'string' && isServerPathKey(k)
        ? '[redacted:path]'
        : redactValue(v, mode)
  }
  return out
}

export type SpanEvent = {
  readonly name: string
  readonly timeUnixNano: string
  readonly attributes: Readonly<Record<string, unknown>>
}

export type SpanExit = {
  readonly _tag: 'Success' | 'Failure' | 'Interrupted'
  readonly cause?: string
}

export type RedactableSpan = {
  readonly name: string
  readonly traceId: string
  readonly spanId: string
  readonly parentSpanId?: string
  readonly kind: string
  readonly startTimeUnixNano: string
  readonly endTimeUnixNano: string
  readonly durationMs: number
  readonly attributes: Readonly<Record<string, unknown>>
  readonly events: readonly SpanEvent[]
  readonly exit: SpanExit
}

/** Return a fresh record; redact exit causes too because stacks can contain secrets. */
export function redactSpan(span: RedactableSpan, mode: RedactorMode = 'client'): RedactableSpan {
  const redactedAttrs = redactAttributes(span.attributes, mode)
  const redactedEvents: SpanEvent[] = span.events.map((ev) => ({
    name: ev.name,
    timeUnixNano: ev.timeUnixNano,
    attributes: redactAttributes(ev.attributes, mode)
  }))
  const exit: SpanExit = span.exit.cause
    ? { _tag: span.exit._tag, cause: redactString(span.exit.cause, mode) }
    : { _tag: span.exit._tag }
  return {
    name: span.name,
    traceId: span.traceId,
    spanId: span.spanId,
    ...(span.parentSpanId ? { parentSpanId: span.parentSpanId } : {}),
    kind: span.kind,
    startTimeUnixNano: span.startTimeUnixNano,
    endTimeUnixNano: span.endTimeUnixNano,
    durationMs: span.durationMs,
    attributes: redactedAttrs,
    events: redactedEvents,
    exit
  }
}

/** Drops the body of a key block the text starts inside, as its cut BEGIN marker leaves the body
 *  unrecognisable to any pattern. */
export function dropPemBodyCutFromBegin(text: string): string {
  const end = /-----END [A-Z ]+-----/.exec(text)
  return end && text.lastIndexOf('-----BEGIN ', end.index) === -1
    ? text.slice(end.index + end[0].length)
    : text
}

/** Redacts the end of a longer text, which may begin inside a credential: drops the partial first
 *  line and a key block cut from its BEGIN marker. */
export function redactTextTail(tail: string): string {
  return redactString(dropPemBodyCutFromBegin(tail.slice(tail.indexOf('\n') + 1 || tail.length)))
}
