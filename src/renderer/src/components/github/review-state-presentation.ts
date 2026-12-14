import { GitMerge, GitPullRequestClosed, GitPullRequestDraft, type LucideIcon } from 'lucide-react'
import type { HostedReviewState } from '../../../../shared/source-control/hosted-review/hosted-review-contracts'

/** Every review surface renders state from here; `unknown` means we have a number but no fetched state. */
export type ReviewStateForDisplay = HostedReviewState | 'unknown' | null | undefined

/** Also the tone for an open issue, which reads the same as an open review. */
export const OPEN_REVIEW_STATE_TONE =
  'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'

type BadgeAppearance = readonly [tone: string, icon: LucideIcon | null]

// Encode state in the glyph too; failing checks must not make a draft PR look closed.
const REVIEW_BADGES = new Map<ReviewStateForDisplay, BadgeAppearance>([
  [
    'merged',
    ['border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-300', GitMerge]
  ],
  [
    'draft',
    ['border-slate-500/30 bg-slate-500/10 text-slate-600 dark:text-slate-300', GitPullRequestDraft]
  ],
  [
    'closed',
    ['border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300', GitPullRequestClosed]
  ],
  ['open', [OPEN_REVIEW_STATE_TONE, null]]
])

export function getReviewStateTone(state: ReviewStateForDisplay): string {
  return REVIEW_BADGES.get(state)?.[0] ?? 'border-border bg-background text-muted-foreground'
}

export function getReviewStateIcon(state: ReviewStateForDisplay): LucideIcon | null {
  return REVIEW_BADGES.get(state)?.[1] ?? null
}
