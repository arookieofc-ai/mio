import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { TerminalGitHubPRLink } from '../../../../../shared/terminal/links/terminal-github-pr-link-detector'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { AppState } from '@/store/types'
import { getPRCommentRequestScope } from '@/store/github/comments/pr-comment-request-scope'
import { translate } from '@/i18n/i18n'
import { toast } from 'sonner'

type AgentSessionPullRequestAttributionArgs = {
  getState: () => AppState
  repo: Repo
  worktree: Pick<Worktree, 'displayName'>
  branch: string
  link: TerminalGitHubPRLink
  sessionId: string
  sessionLabel: string
  agent?: string
}

const pendingAttributions = new Map<string, Promise<void>>()

function singleLine(value: string | undefined, fallback: string): string {
  const normalized = value?.replace(/\s+/gu, ' ').trim()
  return normalized || fallback
}

function inlineCode(value: string): string {
  const longestBacktickRun = Math.max(0, ...[...value.matchAll(/`+/gu)].map(([run]) => run.length))
  const delimiter = '`'.repeat(longestBacktickRun + 1)
  return `${delimiter} ${value} ${delimiter}`
}

function attributionMarker(sessionId: string): string {
  return `<!-- mio-agent-session-attribution:v1:${encodeURIComponent(sessionId)} -->`
}

function attributionBody(args: AgentSessionPullRequestAttributionArgs): string {
  const sessionLabel = singleLine(args.sessionLabel, 'Agent session')
  const sessionId = singleLine(args.sessionId, 'Unknown')
  const workspace = singleLine(args.worktree.displayName, args.repo.displayName)
  const branch = singleLine(args.branch, 'detached HEAD')
  const lines = [
    attributionMarker(args.sessionId),
    `Opened by Mio agent session ${inlineCode(sessionLabel)}.`,
    '',
    `- Session ID: ${inlineCode(sessionId)}`,
    `- Workspace: ${inlineCode(workspace)}`,
    `- Branch: ${inlineCode(branch)}`
  ]
  const agent = singleLine(args.agent, '')
  if (agent) {
    lines.push(`- Agent: ${inlineCode(agent)}`)
  }
  return lines.join('\n')
}

function attributionKey(args: AgentSessionPullRequestAttributionArgs): string {
  return JSON.stringify([
    getRepoExecutionHostId(args.repo),
    args.repo.id,
    args.link.slug.host ?? 'github.com',
    args.link.slug.owner,
    args.link.slug.repo,
    args.link.number,
    args.sessionId
  ])
}

function showAttributionFailure(args: AgentSessionPullRequestAttributionArgs): void {
  const toastId = `mio-agent-session-attribution-failed:${attributionKey(args)}`
  toast.error(
    translate(
      'auto.lib.workItems.github.agentSessionAttributionFailed',
      'Could not add the Mio session to this GitHub PR'
    ),
    {
      id: toastId,
      description: translate(
        'auto.lib.workItems.github.agentSessionAttributionFailedDescription',
        'The PR was created, but its session marker was not posted. Try again to keep the source session visible on GitHub.'
      ),
      duration: Number.POSITIVE_INFINITY,
      dismissible: true,
      action: {
        label: translate('auto.lib.workItems.github.agentSessionAttributionRetry', 'Try again'),
        onClick: () => postAgentSessionPullRequestAttribution(args)
      }
    }
  )
}

/** Posts one durable GitHub marker so a PR can be traced back to its Mio agent session. */
export function postAgentSessionPullRequestAttribution(
  args: AgentSessionPullRequestAttributionArgs
): void {
  const key = attributionKey(args)
  if (pendingAttributions.has(key)) {
    return
  }
  const marker = attributionMarker(args.sessionId)
  const requestScope = getPRCommentRequestScope(args.getState, args.repo.path, args.link.number, {
    repoId: args.repo.id,
    repoOwnerExecutionHostId: getRepoExecutionHostId(args.repo),
    prRepo: args.link.slug
  })
  const request = (async (): Promise<void> => {
    const comments = await requestScope.request(
      'github.prComments',
      { prNumber: args.link.number, noCache: true },
      (requestArgs) => window.api.gh.prComments(requestArgs)
    )
    if (comments.some((comment) => comment.body.includes(marker))) {
      return
    }
    const result = await requestScope.request(
      'github.addIssueComment',
      { number: args.link.number, body: attributionBody(args), type: 'pr' },
      (requestArgs) => window.api.gh.addIssueComment(requestArgs)
    )
    if (!result.ok) {
      throw new Error(result.error)
    }
  })()
  pendingAttributions.set(key, request)
  void request
    .catch((error) => {
      console.warn('Could not attribute GitHub PR to agent session', error)
      showAttributionFailure(args)
    })
    .finally(() => {
      if (pendingAttributions.get(key) === request) {
        pendingAttributions.delete(key)
      }
    })
}
