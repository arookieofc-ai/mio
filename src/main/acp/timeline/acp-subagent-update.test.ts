import { describe, expect, it } from 'vitest'
import { HERMES_ACP_DIALECT } from '../acp-dialects/hermes-dialect'
import { parseAcpSubagentUpdate } from './acp-subagent-update'
import { AcpTimelineTranslator } from './acp-timeline-translator'

const update = (sessionId: string, childSessionId: string, state?: unknown) => ({
  sessionId,
  update: {
    sessionUpdate: 'subagent_update',
    sessionId: childSessionId,
    ...(state === undefined ? {} : { state })
  }
})

describe('ACP subagent_update', () => {
  it('maps lifecycle state and Hermes metadata', () => {
    expect(
      parseAcpSubagentUpdate('session/update', {
        sessionId: 'root',
        update: {
          sessionUpdate: 'subagent_update',
          sessionId: 'child',
          title: 'Audit auth module',
          state: { state: 'running' },
          _meta: { hermes: { tool: 'read_file', tool_count: 3 } }
        }
      })
    ).toEqual({
      outerSessionId: 'root',
      childSessionId: 'child',
      replay: false,
      label: 'Audit auth module',
      state: 'working',
      tool: { name: 'read_file', callKey: 'hermes-tool:3:read_file' }
    })

    expect(
      parseAcpSubagentUpdate(
        'session/update',
        update('root', 'child', { state: 'idle', stopReason: 'end_turn' })
      )
    ).toMatchObject({ state: 'completed' })

    expect(
      parseAcpSubagentUpdate('session/update', {
        sessionId: 'root',
        update: {
          sessionUpdate: 'subagent_update',
          sessionId: 'child',
          state: { state: 'idle', message: 'Upstream 503' },
          _meta: { hermes: { status: 'failed' } }
        }
      })
    ).toMatchObject({ state: 'failed', error: 'Upstream 503' })
  })

  it('tracks top-level and nested children, including child transcript frames', () => {
    const lane = new AcpTimelineTranslator({ sessionId: 'root', dialect: HERMES_ACP_DIALECT })
    lane.openPrompt('prompt-1', 1)

    lane.notification('session/update', update('unknown-parent', 'orphan', { state: 'running' }), 2)
    expect(lane.subagents.drainEvidence()).toEqual([])

    lane.notification(
      'session/update',
      {
        ...update('root', 'child', { state: 'running' }),
        update: { ...update('root', 'child', { state: 'running' }).update, title: 'First pass' }
      },
      3
    )
    expect(lane.subagents.drainEvidence()).toEqual([
      expect.objectContaining({
        type: 'live',
        observedAt: 3,
        restart: true,
        child: expect.objectContaining({
          handle: expect.objectContaining({ idKind: 'task_id', id: 'child' }),
          state: 'working',
          description: 'First pass',
          stoppable: true
        })
      })
    ])

    lane.notification(
      'session/update',
      {
        ...update('root', 'child', { state: 'running' }),
        update: {
          ...update('root', 'child', { state: 'running' }).update,
          _meta: { hermes: { tool: 'read_file', tool_count: 1 } }
        }
      },
      3.5
    )
    expect(lane.subagents.drainEvidence().filter((e) => e.type === 'operation')).toEqual([
      {
        type: 'operation',
        observedAt: 3.5,
        childId: 'child',
        operation: { toolName: 'read_file', basis: 'open', observedAt: 3.5 }
      }
    ])

    const childEvents = lane.notification(
      'session/update',
      {
        sessionId: 'child',
        update: {
          sessionUpdate: 'agent_message_chunk',
          messageId: 'message-1',
          content: { type: 'text', text: 'Child reply.' }
        }
      },
      4
    )
    expect(childEvents).toEqual([
      expect.objectContaining({
        type: 'text.delta',
        item: { id: 'message:["child:message-1","assistant"]' },
        channel: 'assistant',
        text: 'Child reply.',
        producer: { agentId: 'child', producerKind: 'agent' }
      })
    ])
    expect(lane.subagents.drainEvidence()).toEqual([])

    lane.notification(
      'session/update',
      {
        ...update('root', 'child'),
        update: { ...update('root', 'child').update, description: 'Second pass' }
      },
      5
    )
    expect(lane.subagents.drainEvidence()).toEqual([
      expect.objectContaining({
        type: 'live',
        observedAt: 5,
        child: expect.objectContaining({ state: 'working', description: 'Second pass' })
      })
    ])

    lane.notification('session/update', update('child', 'grandchild', { state: 'running' }), 6)
    expect(lane.subagents.drainEvidence()).toEqual([
      expect.objectContaining({
        type: 'live',
        child: expect.objectContaining({ ownerId: 'child', state: 'working' })
      })
    ])

    lane.notification(
      'session/update',
      update('root', 'child', { state: 'idle', stopReason: 'end_turn' }),
      7
    )
    expect(lane.subagents.drainEvidence()).toEqual([
      expect.objectContaining({
        type: 'ended',
        observedAt: 7,
        outcome: 'succeeded',
        lastMessage: 'Child reply.'
      })
    ])

    lane.notification(
      'session/update',
      {
        ...update('root', 'replayed', { state: 'running' }),
        _meta: { isReplay: true }
      },
      8
    )
    expect(lane.subagents.drainEvidence()).toEqual([])
  })

  it('maps Hermes child_update status and transcript frames', () => {
    const lane = new AcpTimelineTranslator({ sessionId: 'root', dialect: HERMES_ACP_DIALECT })
    lane.openPrompt('prompt-1', 1)

    lane.notification(
      'hermes/session/child_update',
      {
        type: 'status',
        rootSessionId: 'root',
        childSessionId: 'child',
        label: 'Delegate task',
        state: 'working',
        started: true
      },
      2
    )
    expect(lane.subagents.drainEvidence()).toEqual([
      expect.objectContaining({
        type: 'live',
        child: expect.objectContaining({ description: 'Delegate task', state: 'working' })
      })
    ])

    lane.notification(
      'hermes/session/child_update',
      {
        type: 'update',
        rootSessionId: 'root',
        childSessionId: 'child',
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'child:call-1',
          title: 'read_file',
          status: 'in_progress',
          rawInput: { path: 'src/app.ts' }
        }
      },
      2.5
    )
    expect(lane.subagents.drainEvidence().filter((e) => e.type === 'operation')).toEqual([
      {
        type: 'operation',
        observedAt: 2.5,
        childId: 'child',
        operation: {
          toolName: 'read_file',
          input: 'src/app.ts',
          basis: 'open',
          observedAt: 2.5
        }
      }
    ])

    const events = lane.notification(
      'hermes/session/child_update',
      {
        type: 'update',
        rootSessionId: 'root',
        childSessionId: 'child',
        update: {
          sessionUpdate: 'agent_message_chunk',
          messageId: 'message-1',
          content: { type: 'text', text: 'Delegate finished.' }
        }
      },
      3
    )
    expect(events).toEqual([
      expect.objectContaining({ type: 'text.delta', text: 'Delegate finished.' })
    ])

    lane.notification(
      'hermes/session/child_update',
      {
        type: 'status',
        rootSessionId: 'root',
        childSessionId: 'child',
        state: 'completed'
      },
      4
    )
    expect(lane.subagents.drainEvidence()).toEqual([
      expect.objectContaining({
        type: 'ended',
        outcome: 'succeeded',
        lastMessage: 'Delegate finished.'
      })
    ])
  })
})
