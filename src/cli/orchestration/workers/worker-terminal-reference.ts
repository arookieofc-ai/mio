import { MIO_SESSION_ADDRESS_PREFIX } from '../../../shared/agent-session/identity/mio-session-address-prefix'
import { CHAT_PANE_ADDRESS_PREFIX } from '../../../shared/agent-session/view/chat-pane-address'
import { structuredAgentSessionHostTabId } from '../../../shared/agent-session/view/structured-agent-session-host-tab-id'
import type { RuntimeMobileSessionTabsResult } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'

const CHAT_TAB_PREFIXES = [CHAT_PANE_ADDRESS_PREFIX, structuredAgentSessionHostTabId('')]
const TAB_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function copiedField(value: string, key: string): string | undefined {
  const prefix = `${key.toLowerCase()}:`
  for (const line of value.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed.toLowerCase().startsWith(prefix)) {
      return trimmed.slice(prefix.length).trim() || undefined
    }
  }
  return undefined
}

/** Copy Tab ID names the whole tab, while a worker needs a specific chat or terminal pane. */
export async function resolveWorkerTerminalReference(
  client: RuntimeClient,
  terminal: string,
  remote: boolean
): Promise<string> {
  const id = copiedField(terminal, 'mioTabId') ?? terminal.trim()
  const lowerId = id.toLowerCase()
  const prefix = CHAT_TAB_PREFIXES.find((candidate) => lowerId.startsWith(candidate.toLowerCase()))
  const sessionId =
    copiedField(terminal, 'mioSessionId') ?? (prefix ? id.slice(prefix.length) : undefined)
  if (sessionId) {
    return `${MIO_SESSION_ADDRESS_PREFIX}${sessionId}`
  }
  const explicit = copiedField(terminal, 'terminalTabId')
  const tabId = TAB_UUID.test(explicit ?? id) ? (explicit ?? id).toLowerCase() : explicit
  if (remote) {
    return terminal
  }
  let snapshots: Pick<RuntimeMobileSessionTabsResult, 'tabs'>[]
  try {
    const { result } = await client.call<{ snapshots: typeof snapshots }>(
      'session.tabs.listAll',
      {}
    )
    snapshots = Array.isArray(result?.snapshots) ? result.snapshots : []
  } catch (error) {
    if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
      return terminal
    }
    throw error
  }
  // Reopened chat tabs copy a generated tab id instead of the session id, so ask the host.
  const chat = snapshots
    .flatMap(({ tabs }) => tabs)
    .find((tab) => tab.type === 'agent-session' && tab.id === id)
  if (chat?.type === 'agent-session') {
    return `${MIO_SESSION_ADDRESS_PREFIX}${chat.sessionId}`
  }
  if (!tabId) {
    return terminal
  }
  const panes = snapshots.flatMap(({ tabs }) =>
    tabs.flatMap((tab) =>
      tab.type === 'terminal' && tab.parentTabId === tabId ? [tab.terminal] : []
    )
  )
  if (panes.length === 0) {
    return terminal
  }
  if (panes.length === 1 && panes[0]) {
    return panes[0]
  }
  const nextSteps = panes.flatMap((handle) => (handle ? [`--terminal ${handle}`] : []))
  if (nextSteps.length === 0) {
    throw new RuntimeClientError(
      'terminal_not_ready',
      `Tab ${tabId} has no running terminal yet.`,
      {
        nextSteps: ['Open the tab in Mio, then retry.']
      }
    )
  }
  throw new RuntimeClientError(
    'invalid_argument',
    `Tab ${tabId} holds ${panes.length} terminals. Pass one of their handles as --terminal.`,
    { nextSteps }
  )
}
