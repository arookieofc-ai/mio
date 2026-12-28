import type { StructuredAgentSessionReadEffects } from './structured-agent-session-read-owner-contract'
import { sameStructuredReadTarget } from '@/attention/agent-subject-read-actions'
import { structuredAgentSessionTargetForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { AgentSessionSubscribeEvent } from '../../../../../../../shared/agent-session/agent-session-wire'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { createTerminalGitHubPRLinkDetector } from '../../../../../../../shared/terminal/links/terminal-github-pr-link-detector'
import {
  nativeChatCommandOutputText,
  nativeChatOpenedPullRequestKey,
  pullRequestsOpenedBy
} from '../../../../../../../shared/native-chat/tools/native-chat-opened-pull-requests'
import { nativeChatToolCallScript } from '../../../../../../../shared/native-chat/tools/native-chat-tool-call-script'
import { getStructuredAgentSessionTabs } from '../../status/structured-agent-session-tabs'

/** Records PRs a chat's tools print (e.g. `gh pr create`) on its workspace, like terminal output. */
export function createStructuredAgentSessionPRLinkObserver(
  sessionId: string,
  target: RuntimeClientTarget
): (
  event: AgentSessionSubscribeEvent,
  getState: StructuredAgentSessionReadEffects['getState']
) => void {
  const detect = createTerminalGitHubPRLinkDetector()
  const openedByThisSession = new Set<string>()
  return (event, getState) => {
    // Why: only live batches; replayed history would re-link PRs the user may have unlinked.
    if (event.type !== 'batch') {
      return
    }
    const openedByCreateCommands = event.batch.items.flatMap((item) => {
      const body = item.body
      if (body.kind !== 'tool-call' || body.state === 'running' || !body.output) {
        return []
      }
      const script = nativeChatToolCallScript(body.name, body.input)
      return script
        ? pullRequestsOpenedBy(script, nativeChatCommandOutputText(body.output.head))
        : []
    })
    const openedByCreateCommandKeys = new Set(
      openedByCreateCommands.map(nativeChatOpenedPullRequestKey)
    )
    for (const key of openedByCreateCommandKeys) {
      openedByThisSession.add(key)
    }
    const links = event.batch.items.flatMap((item) =>
      item.body.kind === 'tool-call' && item.body.output?.head
        ? detect(`${item.body.output.head}\n`)
        : []
    )
    if (!links.length) {
      return
    }
    const state = getState()
    const tab = getStructuredAgentSessionTabs(state.unifiedTabsByWorktree).find((candidate) => {
      const tabTarget =
        candidate.entityId === sessionId && structuredAgentSessionTargetForTab(state, candidate)
      return Boolean(tabTarget && sameStructuredReadTarget(tabTarget, target))
    })
    if (!tab) {
      return
    }
    const sessionLabel = tab.customLabel?.trim() || tab.label.trim() || 'Agent session'
    for (const link of links) {
      const openedBySession = openedByThisSession.has(
        nativeChatOpenedPullRequestKey({
          provider: 'github',
          url: link.url,
          slug: link.slug,
          number: link.number
        })
      )
      state.observeTerminalGitHubPullRequestLink(tab.worktreeId, link, {
        kind: 'agent-session',
        tabId: tab.id,
        ...(openedBySession
          ? {
              pullRequestCreation: {
                sessionId,
                sessionLabel,
                ...(tab.agentSessionAgent ? { agent: tab.agentSessionAgent } : {})
              }
            }
          : {})
      })
    }
  }
}
