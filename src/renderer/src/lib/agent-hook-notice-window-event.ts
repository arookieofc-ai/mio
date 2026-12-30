import type { AgentHookNotice } from '../../../shared/agent-hook-listener/configuration/agent-hook-notice'

export type AgentHookNoticeWindowDetail = { ptyId?: string; notice: AgentHookNotice }

const AGENT_HOOK_NOTICE_EVENT = 'mio:agent-hook-notice'

function isAgentHookNoticeWindowDetail(value: unknown): value is AgentHookNoticeWindowDetail {
  return typeof value === 'object' && value !== null && 'notice' in value
}

export function emitAgentHookNoticeWindowEvent(detail: AgentHookNoticeWindowDetail): void {
  window.dispatchEvent(new CustomEvent(AGENT_HOOK_NOTICE_EVENT, { detail }))
}

export function onAgentHookNotice(
  listener: (detail: AgentHookNoticeWindowDetail) => void
): () => void {
  const handle = (event: Event): void => {
    const detail: unknown = event instanceof CustomEvent ? event.detail : undefined
    if (isAgentHookNoticeWindowDetail(detail)) {
      listener(detail)
    }
  }
  window.addEventListener(AGENT_HOOK_NOTICE_EVENT, handle)
  return () => window.removeEventListener(AGENT_HOOK_NOTICE_EVENT, handle)
}
