import {
  AGENT_SESSION_LOOP_EXPIRY_MS,
  AGENT_SESSION_LOOP_MAX_INTERVAL_MS,
  AGENT_SESSION_LOOP_MAX_PER_SESSION,
  AGENT_SESSION_LOOP_MIN_INTERVAL_MS,
  type AgentSessionLoopDescriptor,
  type AgentSessionLoopOperation,
  type AgentSessionLoopResult
} from '../../../../shared/agent-session/session-loops/agent-session-loop-types'

export type SessionLoopMutationOutput = {
  changed: boolean
  nextLoops: AgentSessionLoopDescriptor[]
  nextSeq: number
  result: AgentSessionLoopResult
}

function selectTargetLoops(
  loops: readonly AgentSessionLoopDescriptor[],
  loopId: string | undefined
): AgentSessionLoopDescriptor[] {
  if (!loopId) {
    return [...loops]
  }
  const normalized = loopId.trim().toLowerCase()
  return loops.filter((loop) => loop.id.toLowerCase() === normalized)
}

function cloneLoops(loops: readonly AgentSessionLoopDescriptor[]): AgentSessionLoopDescriptor[] {
  return loops.map((loop) => ({ ...loop }))
}

export function applySessionLoopOperation(args: {
  sessionId: string
  existing: readonly AgentSessionLoopDescriptor[]
  seq: number
  operation: AgentSessionLoopOperation
  now: number
}): SessionLoopMutationOutput {
  const { sessionId, existing, seq, operation, now } = args

  function failure(error: string): SessionLoopMutationOutput {
    return {
      changed: false,
      nextLoops: [...existing],
      nextSeq: seq,
      result: { ok: false, error, loops: cloneLoops(existing) }
    }
  }

  switch (operation.action) {
    case 'list':
      return {
        changed: false,
        nextLoops: [...existing],
        nextSeq: seq,
        result: { ok: true, loops: cloneLoops(existing) }
      }

    case 'edit':
    case 'create': {
      const prompt = operation.prompt.trim()
      if (!prompt) {
        return failure('Prompt cannot be empty.')
      }
      if (operation.action === 'edit') {
        const target = existing.find((loop) => loop.id === operation.loopId)
        if (!target) {
          return failure(`No loop found with id "${operation.loopId}".`)
        }
        const edited = { ...target, prompt }
        const nextLoops = existing.map((loop) => (loop === target ? edited : loop))
        return {
          changed: prompt !== target.prompt,
          nextLoops,
          nextSeq: seq,
          result: { ok: true, loops: cloneLoops(nextLoops), affected: [{ ...edited }] }
        }
      }
      if (
        operation.intervalMs < AGENT_SESSION_LOOP_MIN_INTERVAL_MS ||
        operation.intervalMs > AGENT_SESSION_LOOP_MAX_INTERVAL_MS
      ) {
        return failure('Loop interval must be between 1s and 7d.')
      }
      if (existing.length >= AGENT_SESSION_LOOP_MAX_PER_SESSION) {
        return failure(
          `At most ${AGENT_SESSION_LOOP_MAX_PER_SESSION} concurrent loops are allowed per chat.`
        )
      }
      const nextSeq = seq + 1
      const created: AgentSessionLoopDescriptor = {
        id: `loop-${nextSeq}`,
        sessionId,
        prompt,
        intervalMs: operation.intervalMs,
        status: 'active',
        createdAt: now,
        expiresAt: now + AGENT_SESSION_LOOP_EXPIRY_MS,
        nextRunAt: now,
        lastTriggeredAt: null,
        runCount: 0,
        pendingWhileBusy: false
      }
      const nextLoops = [...existing, created]
      return {
        changed: true,
        nextLoops,
        nextSeq,
        result: { ok: true, loops: cloneLoops(nextLoops), affected: [{ ...created }] }
      }
    }

    case 'pause':
    case 'resume':
    case 'stop': {
      const { action, loopId } = operation
      const targets = selectTargetLoops(existing, loopId)
      if (targets.length === 0) {
        if (loopId) {
          return failure(`No loop found with id "${loopId}".`)
        }
        return failure(
          action === 'resume' ? 'No loops in this chat.' : 'No active loops in this chat.'
        )
      }
      const targetIds = new Set(targets.map((item) => item.id))
      if (action === 'stop') {
        const nextLoops = existing.filter((item) => !targetIds.has(item.id))
        return {
          changed: true,
          nextLoops,
          nextSeq: seq,
          result: { ok: true, loops: cloneLoops(nextLoops), affected: cloneLoops(targets) }
        }
      }
      const nextLoops = existing.map((item): AgentSessionLoopDescriptor => {
        if (!targetIds.has(item.id)) {
          return item
        }
        return {
          ...item,
          status: action === 'pause' ? 'paused' : 'active',
          nextRunAt: action === 'pause' ? null : now + item.intervalMs,
          pendingWhileBusy: false
        }
      })
      return {
        changed: true,
        nextLoops,
        nextSeq: seq,
        result: {
          ok: true,
          loops: cloneLoops(nextLoops),
          affected: cloneLoops(nextLoops.filter((item) => targetIds.has(item.id)))
        }
      }
    }
  }
}
