import React from 'react'
import { getCheckConclusion } from '@/components/github/pr-check-counts'
import {
  AlertTriangle,
  CircleCheck,
  CircleX,
  LoaderCircle,
  CircleDashed,
  CircleMinus,
  GitPullRequest
} from 'lucide-react'
import type { PRInfo } from '../../../../../../shared/github/pull-requests/pull-request-types'
import type { PRCheckDetail } from '../../../../../../shared/github/checks/check-types'

export const PullRequestIcon = GitPullRequest

export function checkPresentationKey(check: PRCheckDetail): string {
  return check.gitlabAllowedFailure === true && check.conclusion === 'neutral'
    ? 'gitlabAllowedFailure'
    : getCheckConclusion(check)
}

const CHECK_APPEARANCE = {
  gitlabAllowedFailure: [AlertTriangle, 'text-amber-500'],
  success: [CircleCheck, 'text-emerald-500'],
  failure: [CircleX, 'text-rose-500'],
  pending: [LoaderCircle, 'text-amber-500'],
  cancelled: [CircleX, 'text-muted-foreground/60'],
  skipped: [CircleMinus, 'text-muted-foreground/60'],
  neutral: [CircleDashed, 'text-muted-foreground'],
  timed_out: [CircleX, 'text-rose-500'],
  action_required: [AlertTriangle, 'text-amber-500'],
  stale: [CircleDashed, 'text-muted-foreground']
} as const

export const CHECK_ICON: Record<
  string,
  React.ComponentType<{ className?: string }>
> = Object.fromEntries(Object.entries(CHECK_APPEARANCE).map(([key, [icon]]) => [key, icon]))

export const CHECK_COLOR: Record<string, string> = Object.fromEntries(
  Object.entries(CHECK_APPEARANCE).map(([key, [, color]]) => [key, color])
)

export function prStateColor(state: PRInfo['state']): string {
  switch (state) {
    case 'merged':
      return 'bg-purple-500/15 text-purple-500 border-purple-500/20'
    case 'closed':
      return 'bg-destructive/10 text-destructive border-destructive/20'
    case 'draft':
      return 'bg-muted text-muted-foreground/70 border-border'
    case 'open':
      return 'bg-emerald-500/15 text-emerald-500 border-emerald-500/20'
  }
}
