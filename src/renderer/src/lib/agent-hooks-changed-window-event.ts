import { hostWindowEvent } from './host-window-event'

/** A host's managed agent hook write settled (another window, the CLI or startup), so its Settings rows re-read. */
const agentHooksChanged = hostWindowEvent('mio:agent-hooks-changed')

export const emitAgentHooksChangedWindowEvent = agentHooksChanged.emit
export const onAgentHooksChanged = agentHooksChanged.on
