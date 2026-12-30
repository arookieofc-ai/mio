export const AGENT_SESSION_LOOP_RUNTIME_CAPABILITY = 'agent-session.loop.v1' as const
export const AGENT_SESSION_LOOP_EDIT_RUNTIME_CAPABILITY = 'agent-session.loop.edit.v1' as const

export const AGENT_SESSION_LOOP_MIN_INTERVAL_MS = 1_000
export const AGENT_SESSION_LOOP_DEFAULT_INTERVAL_MS = 10 * 60_000
export const AGENT_SESSION_LOOP_MAX_INTERVAL_MS = 7 * 24 * 60 * 60_000
export const AGENT_SESSION_LOOP_EXPIRY_MS = 3 * 24 * 60 * 60_000
export const AGENT_SESSION_LOOP_MAX_PER_SESSION = 20

export type AgentSessionLoopStatus = 'active' | 'paused'

export type AgentSessionLoopDescriptor = {
  id: string
  sessionId: string
  prompt: string
  intervalMs: number
  status: AgentSessionLoopStatus
  createdAt: number
  expiresAt: number
  nextRunAt: number | null
  lastTriggeredAt: number | null
  runCount: number
  /** True when a scheduled tick arrived while the session was busy and is waiting for idle. */
  pendingWhileBusy: boolean
}

export type AgentSessionLoopOperation =
  | { action: 'list' }
  | { action: 'create'; prompt: string; intervalMs: number }
  | { action: 'edit'; loopId: string; prompt: string }
  | { action: 'pause'; loopId?: string }
  | { action: 'resume'; loopId?: string }
  | { action: 'stop'; loopId?: string }

export type AgentSessionLoopResult =
  | {
      ok: true
      loops: AgentSessionLoopDescriptor[]
      affected?: AgentSessionLoopDescriptor[]
    }
  | {
      ok: false
      error: string
      loops: AgentSessionLoopDescriptor[]
    }

export type AgentSessionLoopStreamEvent = {
  type: 'loops'
  sessionId: string
  loops: AgentSessionLoopDescriptor[]
}
