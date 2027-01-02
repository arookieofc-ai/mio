import {
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  type LucideIcon
} from 'lucide-react-native'
import type { MobileStatusToken } from '../pull-request/checks/pr-checks-presentation'

type PRStateVisual = { token: MobileStatusToken; icon: () => LucideIcon }

// Desktop tones and glyphs, shared by the workspace badge and PR sidebar.
const PR_STATE_VISUALS = new Map<string, PRStateVisual>([
  ['merged', { token: 'statusPurple', icon: () => GitMerge }],
  ['open', { token: 'statusGreen', icon: () => GitPullRequest }],
  ['closed', { token: 'statusRed', icon: () => GitPullRequestClosed }],
  ['draft', { token: 'textSecondary', icon: () => GitPullRequestDraft }]
])

export function prStateToken(state: string): MobileStatusToken {
  return PR_STATE_VISUALS.get(state.toLowerCase())?.token ?? 'textSecondary'
}

export function prStateIcon(state: string): LucideIcon {
  const visual = PR_STATE_VISUALS.get(state.toLowerCase())
  return visual ? visual.icon() : GitPullRequest
}
