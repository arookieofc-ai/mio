import {
  AGENT_JOURNAL_THREAD_SCOPE,
  type AgentJournalProducerLinkage
} from '../../../shared/agent-session/journal/agent-session-journal-types'
import type {
  ProviderTimelineEvent,
  ProviderTimelineJoin,
  ProviderTimelineTextItem
} from '../../native-chat/agent-session-timeline/provider-timeline-event'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { AGENT_CHILD_WORK_LAST_MESSAGE_MAX_LENGTH } from '../../../shared/agent-status/child-work/agent-status-child-work'
import type {
  AcpChildSessionReport,
  AcpDialect,
  AcpDialectNotification
} from '../acp-dialects/acp-dialect'
import type { SessionNotification } from '../generated/acp-protocol.generated'
import { acpNotificationEnvelopeSchema, readAcpSessionEvent } from '../protocol/acp-session-events'
import { parseAcpSubagentUpdate } from './acp-subagent-update'
import { announcedAcpChildReport, scopeAcpChildUpdate } from './acp-child-session-updates'
import { recordAcpChildToolOperation } from './acp-child-tool-operation'
import { acpSubagentOutcome, type AcpSubagents } from './acp-subagents'
import type { AcpToolTimeline } from './acp-tool-timeline'
import { acpNamedTextKey } from './acp-turn-messages'

const textKey = (item: ProviderTimelineTextItem): string => ('id' in item ? item.id : item.stream)

const sessionSchema = lazyZodSchema(() => z.object({ sessionId: z.string() }))

export class AcpChildSessions {
  private readonly openText = new Map<string, ProviderTimelineTextItem>()
  private readonly replies = new Map<string, { item: string; text: string; final: boolean }>()
  private readonly running = new Set<string>()
  private readonly executing = new Set<string>()
  private readonly announcedChildren = new Map<string, string | undefined>()

  constructor(
    private readonly rootSessionId: string,
    private readonly dialect: AcpDialect,
    private readonly subagents: AcpSubagents,
    private readonly tools: AcpToolTimeline
  ) {}

  live(): readonly string[] {
    return [...this.running]
  }

  started(id: string): boolean {
    return this.executing.has(id)
  }

  carryRunning(ids: readonly string[]): void {
    if (this.dialect.childSessionStop) {
      for (const id of ids) {
        this.running.add(id)
        this.executing.add(id)
      }
    }
  }

  notification(
    method: string,
    params: unknown,
    extension: AcpDialectNotification | undefined,
    loading: boolean,
    /** The open root turn, where a newly seen subagent is announced. */
    turn: string | undefined,
    at: number
  ): ProviderTimelineEvent[] | undefined {
    const subagentUpdate = parseAcpSubagentUpdate(method, params)
    if (subagentUpdate) {
      return this.handleSubagentUpdate(subagentUpdate, loading, turn, at)
    }
    const session = sessionSchema.safeParse(params)
    if (session.success && session.data.sessionId !== this.rootSessionId) {
      const id = session.data.sessionId
      const child = acpNotificationEnvelopeSchema.safeParse(params)
      if (loading || !this.subagents.has(id) || !child.success || child.data._meta?.isReplay) {
        return []
      }
      if (this.announcedChildren.has(id)) {
        const parsed = readAcpSessionEvent(params)
        if (parsed?.kind === 'known') {
          const parentAgentId = this.announcedChildren.get(id)
          return this.frame(
            {
              ...parsed.notification,
              sessionId: this.rootSessionId,
              update: scopeAcpChildUpdate(id, parsed.notification.update)
            },
            {
              agentId: id,
              producerKind: 'agent',
              ...(parentAgentId ? { parentAgentId } : {})
            },
            at,
            true
          )
        }
      }
      const state = this.dialect.subagentSessionEnd?.(method, params)
      return state ? this.subagents.reconcile(id, state, this.rootSessionId, at) : []
    }
    if (extension?.disposition !== 'map' || !extension.child) {
      return undefined
    }
    return extension.replay || loading ? [] : this.report(extension.child, turn, at)
  }

  private handleSubagentUpdate(
    update: NonNullable<ReturnType<typeof parseAcpSubagentUpdate>>,
    loading: boolean,
    turn: string | undefined,
    at: number
  ): ProviderTimelineEvent[] {
    if (loading || update.replay) {
      return []
    }
    const child = announcedAcpChildReport(
      update,
      this.rootSessionId,
      (id) => this.subagents.has(id),
      (id) => this.subagents.has(id),
      (id) => this.subagents.isEnded(id)
    )
    if (!child) {
      return []
    }
    this.announcedChildren.set(child.agentId, child.parentAgentId)
    const events = this.report(child, turn, at)
    if (
      update.tool &&
      (update.state === undefined || acpSubagentOutcome(update.state) === undefined)
    ) {
      this.subagents.toolCalled(child.agentId, update.tool.callKey, { name: update.tool.name }, at)
    }
    return events
  }

  private report(
    child: AcpChildSessionReport,
    turn: string | undefined,
    at: number
  ): ProviderTimelineEvent[] {
    const { rootSessionId, subagents } = this
    if (child.rootSessionId !== rootSessionId) {
      return []
    }
    const known = subagents.has(child.agentId)
    if (child.started) {
      this.replies.delete(child.agentId)
    }
    const latest = this.replies.get(child.agentId)
    const reply = child.state === 'completed' && latest?.final ? latest.text : undefined
    const hasLifecycleUpdate =
      child.state !== undefined ||
      child.started === true ||
      child.label !== undefined ||
      child.error !== undefined
    const events =
      known && !hasLifecycleUpdate
        ? []
        : subagents.translate(
            [
              {
                id: child.agentId,
                ...(child.state !== undefined
                  ? { state: child.state }
                  : known
                    ? {}
                    : { state: 'working' as const }),
                ...(child.label ? { label: child.label } : {}),
                ...(child.started ? { restart: true as const } : {}),
                ...(child.error ? { error: child.error } : {}),
                ...(reply ? { reply } : {}),
                ...(child.parentAgentId ? { ownerId: child.parentAgentId } : {})
              }
            ],
            { thread: rootSessionId, ...(turn === undefined ? {} : { turn }) },
            at
          )
    if (child.update) {
      events.push(
        ...this.frame(
          child.update,
          {
            agentId: child.agentId,
            producerKind: 'agent',
            ...(child.parentAgentId ? { parentAgentId: child.parentAgentId } : {})
          },
          at,
          known || child.started === true || child.state !== undefined
        )
      )
    }
    if (child.state === undefined || acpSubagentOutcome(child.state) === undefined) {
      if (child.state !== undefined || !known) {
        this.running.add(child.agentId)
      }
      if ((child.started || child.update) && this.running.has(child.agentId)) {
        this.executing.add(child.agentId)
      }
    } else {
      this.running.delete(child.agentId)
      this.executing.delete(child.agentId)
      this.replies.delete(child.agentId)
      events.push(
        ...this.closeText(`${child.agentId}:assistant`),
        ...this.closeText(`${child.agentId}:reasoning`)
      )
    }
    return events
  }

  private frame(
    notification: SessionNotification,
    producer: AgentJournalProducerLinkage & { agentId: string },
    at: number,
    allowOperation: boolean
  ): ProviderTimelineEvent[] {
    const join = { thread: notification.sessionId }
    const placed: ProviderTimelineJoin = { ...join, scope: AGENT_JOURNAL_THREAD_SCOPE }
    const update = notification.update
    let events: ProviderTimelineEvent[]
    if (
      update.sessionUpdate === 'agent_message_chunk' ||
      update.sessionUpdate === 'agent_thought_chunk'
    ) {
      if (update.content.type !== 'text') {
        return []
      }
      const channel = update.sessionUpdate === 'agent_thought_chunk' ? 'reasoning' : 'assistant'
      const item = update.messageId
        ? { id: acpNamedTextKey(update.messageId, channel) }
        : { stream: `${producer.agentId}:${update.sessionUpdate}` }
      const slot = `${producer.agentId}:${channel}`
      const open = this.openText.get(slot)
      events = [
        ...(open === undefined || textKey(open) === textKey(item) ? [] : this.closeText(slot)),
        { type: 'text.delta', item, channel, text: update.content.text }
      ]
      this.openText.set(slot, item)
      if (channel === 'assistant') {
        this.recordReply(producer.agentId, textKey(item), update.content.text)
      }
    } else if (
      update.sessionUpdate === 'tool_call' ||
      update.sessionUpdate === 'tool_call_update'
    ) {
      const latest = this.replies.get(producer.agentId)
      if (update.sessionUpdate === 'tool_call' && latest) {
        latest.final = false
      }
      events = this.tools.translate(update, this.dialect, join, at)
      recordAcpChildToolOperation(
        events,
        update,
        producer.agentId,
        allowOperation,
        this.subagents,
        at
      )
    } else {
      return []
    }
    return events.map((event) =>
      event.type === 'item.open' ||
      event.type === 'item.update' ||
      event.type === 'item.close' ||
      event.type === 'text.delta'
        ? { ...event, join: placed, producer }
        : event.type === 'provider.frame'
          ? { ...event, join: placed }
          : event
    )
  }

  private recordReply(agentId: string, item: string, text: string): void {
    const reply = this.replies.get(agentId)
    const prior = reply?.item === item ? reply.text : ''
    this.replies.set(agentId, {
      item,
      text: prior + text.slice(0, AGENT_CHILD_WORK_LAST_MESSAGE_MAX_LENGTH - prior.length),
      final: true
    })
  }

  private closeText(slot: string): ProviderTimelineEvent[] {
    const item = this.openText.get(slot)
    this.openText.delete(slot)
    const join = { thread: this.rootSessionId, scope: AGENT_JOURNAL_THREAD_SCOPE }
    return item ? [{ type: 'text.close', item, join }] : []
  }
}
