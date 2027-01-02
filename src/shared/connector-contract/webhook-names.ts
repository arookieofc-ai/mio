// Names the cloud and the machine share for webhooks; desktop values have a parity-tested mirror.

// Minted by the cloud. A hook's rule on its host is webhookRuleId(hookId); its calls' actor is webhookActorId(hookId).
export const WEBHOOK_HOOK_ID_PATTERN = /^wh_[A-Za-z0-9]{16}$/
export const WEBHOOK_CALL_ID_PATTERN = /^call_[A-Za-z0-9]{20}$/

const RULE_ID_PREFIX = 'wh-'
const ACTOR_ID_PREFIX = 'webhook:'

function hookIdAfter(prefix: string, id: string): string | null {
  const hookId = id.startsWith(prefix) ? id.slice(prefix.length) : ''
  return WEBHOOK_HOOK_ID_PATTERN.test(hookId) ? hookId : null
}

export function webhookRuleId(hookId: string): string {
  return `${RULE_ID_PREFIX}${hookId}`
}

/** The hook a rule id names, or null for any other rule. */
export function hookIdOfRule(ruleId: string): string | null {
  return hookIdAfter(RULE_ID_PREFIX, ruleId)
}

export function webhookActorId(hookId: string): string {
  return `${ACTOR_ID_PREFIX}${hookId}`
}

/** The hook a trigger event's actor names, or null for a person. */
export function hookIdOfActor(actorId: string): string | null {
  return hookIdAfter(ACTOR_ID_PREFIX, actorId)
}

/** Senders whose signatures the cloud checks natively; a hook without one is key-only. */
export const WEBHOOK_ADAPTERS = [
  'standard',
  'github',
  'sentry',
  'linear',
  'pagerduty',
  'stripe'
] as const
export type WebhookAdapterId = (typeof WEBHOOK_ADAPTERS)[number]

/**
 * Runs started per exact rolling hour: a hook's own cap (the owner may set 1 up to the default), and
 * its account's, of which one hook takes at most 2/3.
 */
export const WEBHOOK_RUN_CAPS = { hookDefault: 200, account: 300 } as const

/**
 * A call's state, in the words of the automation's run history. The cloud keeps its own part:
 * queued, delivered or started, then refused, missed, unavailable or cancelled; the host keeps how its
 * run went.
 */
export const WEBHOOK_CALL_STATES = [
  'queued',
  'ignored',
  'paused',
  'delivered',
  'cancelled',
  'waiting_capacity',
  'started',
  'folded',
  'refused',
  'missed',
  'unavailable',
  'completed',
  'failed',
  'unverifiable'
] as const
export type WebhookCallState = (typeof WEBHOOK_CALL_STATES)[number]
