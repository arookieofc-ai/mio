import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useWindowDimensions } from 'react-native'
import type { AgentSessionMcpServer } from '../../../../../src/shared/agent-session/options/protocol/agent-session-mcp'
import type { BotToolProblem } from '../../../../../src/shared/bot-tools'
import { createAgentSessionMcpPanelHook } from '../../../../../src/shared/agent-session/view/use-agent-session-mcp-panel'
import {
  newMcpProblemsRequestId,
  MIO_MCP_SOURCE,
  uncheckedMioMcpServerIds,
  withMioMcpProblems
} from '../../../../../src/shared/agent-session/view/agent-session-mcp-server-presentation'
import {
  MobileMcpSignInSheet,
  type McpSignInTarget
} from '../../../mcp-servers/MobileMcpSignInSheet'
import {
  mcpServerProblemsCancel,
  mcpServerProblemsRead
} from '../../../mcp-servers/mcp-server-operations'
import { useMcpHostName } from '../../../mcp-servers/use-mcp-host-name'
import { openExternalLink } from '../../../platform/external-links/external-link'
import { useMobileNativeChatLowerGeometry } from '../lower-region/mobile-native-chat-lower-region-context'
import type { MobileStructuredMcpPanel } from './use-mobile-structured-mcp-panel'
import { MobileNativeChatMcpPanel } from './MobileNativeChatMcpPanel'

const useAgentSessionMcpPanel = createAgentSessionMcpPanelHook({
  useCallback,
  useEffect,
  useRef,
  useState
})

// Of the chat's visible height, which shrinks while the keyboard is up; Mio's group above the
// agent's own gets more of it.
const LIST_SHARE = 0.4
const LIST_SHARE_WITH_MIO = 0.5
// The host's check starts every server in its list; Settings waits as long.
const PROBLEMS_TIMEOUT_MS = 120_000
const NO_PROBLEMS: Readonly<Record<string, BotToolProblem>> = {}

/** The `/mcp` tray on the composer's top edge; each opening reads the servers afresh. */
export function MobileNativeChatMcpTray({
  panel
}: {
  panel: MobileStructuredMcpPanel | null | undefined
}): React.JSX.Element | null {
  return panel?.open ? <McpTrayContent panel={panel} /> : null
}

/**
 * The problems of an at-rest chat's Mio servers (`ids`, a comma-joined key; none when empty) by
 * server id, from the check its MCP servers page runs over just those; one run per tray opening,
 * ended when the tray closes or the agent starts.
 */
function useMioMcpProblems(
  mio: MobileStructuredMcpPanel['mio'],
  ids: string
): Readonly<Record<string, BotToolProblem>> {
  const [problems, setProblems] = useState(NO_PROBLEMS)
  const client = mio?.client
  const agent = mio?.agent
  useEffect(() => {
    if (!client || !ids) {
      return undefined
    }
    let live = true
    const requestId = newMcpProblemsRequestId()
    // Only Claude Code and Codex run the check; the host picks Claude Code for the rest.
    const checker = agent === 'claude' || agent === 'codex' ? agent : undefined
    void mcpServerProblemsRead
      .request(
        client,
        { ...(checker ? { agent: checker } : {}), ids: ids.split(','), requestId },
        { timeoutMs: PROBLEMS_TIMEOUT_MS }
      )
      .then((reply) => {
        if (live) {
          setProblems(mcpServerProblemsRead.interpret(reply).problems)
        }
      })
      // A check that can't run leaves the rows as the host listed them.
      .catch(() => {})
    return () => {
      live = false
      void mcpServerProblemsCancel.request(client, { requestId }).catch(() => {})
    }
  }, [agent, client, ids])
  return problems
}

function McpTrayContent({ panel }: { panel: MobileStructuredMcpPanel }) {
  const openUrl = useCallback((url: string) => {
    void openExternalLink(url)
  }, [])
  // Only a host whose MCP servers are on (it has their page) says a reconnect is still failing.
  const state = useAgentSessionMcpPanel(panel.request, openUrl, panel.refreshKey, {
    reconnectFeedback: panel.manage !== null
  })
  // Before the agent starts, Mio checks its own servers and signs in to them itself.
  const problems = useMioMcpProblems(
    panel.mio,
    panel.mio ? uncheckedMioMcpServerIds(state.servers) : ''
  )
  const servers = useMemo(
    () => withMioMcpProblems(state.servers, problems, panel.mio?.agent ?? ''),
    [panel.mio?.agent, state.servers, problems]
  )
  const [signingIn, setSigningIn] = useState<McpSignInTarget | null>(null)
  // Only the sign-in sheet names the host.
  const hostName = useMcpHostName(signingIn ? (panel.mio?.hostId ?? '') : '')
  const readAgain = state.retry
  const signInWithMio = useCallback((server: AgentSessionMcpServer) => {
    if (server.mio?.url) {
      setSigningIn({ id: server.mio.id, name: server.name, detail: server.mio.url })
    }
  }, [])
  const window = useWindowDimensions()
  const { allocationHeight } = useMobileNativeChatLowerGeometry()
  const visibleHeight = allocationHeight ? Math.min(window.height, allocationHeight) : window.height
  return (
    <>
      <MobileNativeChatMcpPanel
        {...state}
        servers={servers}
        {...(panel.mio ? { signInWithMio } : {})}
        run={(operation) => void state.run(operation)}
        retry={() => void state.retry()}
        openUrl={openUrl}
        onClose={panel.close}
        onManage={panel.manage}
        agentLabel={panel.agentLabel}
        listMaxHeight={Math.round(
          visibleHeight *
            (servers.some((server) => server.source === MIO_MCP_SOURCE)
              ? LIST_SHARE_WITH_MIO
              : LIST_SHARE)
        )}
      />
      <MobileMcpSignInSheet
        client={panel.mio?.client ?? null}
        server={signingIn}
        hostName={hostName}
        online={panel.mio?.online ?? false}
        onClose={() => setSigningIn(null)}
        onSignedIn={() => {
          setSigningIn(null)
          void readAgain()
        }}
      />
    </>
  )
}
