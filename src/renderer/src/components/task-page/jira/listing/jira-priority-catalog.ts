// Jira instances can use synonymous names for one fallback priority tier.
const PRIORITY_TIERS = [
  [99, 'text-jira-priority-high', ['blocker', 'highest', 'critical']],
  [75, 'text-jira-priority-high', ['high', 'major']],
  [50, 'text-jira-priority-medium', ['medium', 'normal']],
  [25, 'text-jira-priority-low', ['low', 'minor']],
  [1, 'text-jira-priority-low', ['lowest', 'trivial']]
] as const

export const JIRA_FALLBACK_PRIORITY_ORDER: Record<string, number> = Object.fromEntries(
  PRIORITY_TIERS.flatMap(([weight, , aliases]) => aliases.map((name) => [name, weight] as const))
)

export const JIRA_FALLBACK_PRIORITY_TONES: ReadonlyMap<string, string> = new Map(
  PRIORITY_TIERS.flatMap(([, tone, aliases]) => aliases.map((name) => [name, tone] as const))
)
