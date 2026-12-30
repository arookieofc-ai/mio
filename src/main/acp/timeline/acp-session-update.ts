import { hasStructuredPlanSteps, translateStructuredAcpPlanUpdate } from './acp-plan-update'
import type { ProviderTimelineEvent } from '../../native-chat/agent-session-timeline/provider-timeline-event'
import { acpWindowUsage } from './acp-context-usage'
import type { AcpDialect } from '../acp-dialects/acp-dialect'
import type { AcpBackgroundTaskTimeline } from './acp-background-task-timeline'
import type { AcpSubagents } from './acp-subagents'
import type { AcpTurnFailures } from './acp-turn-failures'
import type { AgentJournalTurnScope } from '../../../shared/agent-session/journal/agent-session-journal-turn-scope'
import type { AcpToolTimeline } from './acp-tool-timeline'
import type { SessionNotification, SessionUpdate } from '../generated/acp-protocol.generated'
import { acpNamedTextKey, type AcpTurnMessages } from './acp-turn-messages'

/** Updates that open the turn they belong to. */
export const ACP_SUBSTANTIVE_UPDATES = [
  'user_message_chunk',
  'agent_message_chunk',
  'agent_thought_chunk',
  'tool_call',
  'tool_call_update',
  'plan'
]

export function acpUpdateOpensTurn(
  update: SessionUpdate | undefined,
  dialect: AcpDialect
): boolean {
  return (
    update !== undefined &&
    (ACP_SUBSTANTIVE_UPDATES.includes(update.sessionUpdate) ||
      (dialect.structuredPlanTasks === true &&
        update.sessionUpdate === 'plan_update' &&
        hasStructuredPlanSteps(update)))
  )
}

export function acpSessionUpdate(
  notification: SessionNotification,
  turn: string | undefined,
  at: number,
  context: {
    tools: AcpToolTimeline
    dialect: AcpDialect
    backgroundTasks: AcpBackgroundTaskTimeline
    subagents: AcpSubagents
    failures: AcpTurnFailures
    messageKey?: string
    messages: AcpTurnMessages
    running?: string
    scope?: AgentJournalTurnScope
  }
): ProviderTimelineEvent[] {
  const update = notification.update
  const join = {
    join: {
      thread: notification.sessionId,
      ...(turn === undefined ? {} : { turn }),
      ...(context.scope ? { scope: context.scope } : {})
    }
  }
  const retry = context.failures.retry(update, turn, at, join.join)
  if (retry) {
    return retry
  }
  const advanced =
    update.sessionUpdate === 'usage_update' ||
    update.sessionUpdate === 'plan' ||
    update.sessionUpdate === 'plan_update' ||
    ((update.sessionUpdate === 'agent_message_chunk' ||
      update.sessionUpdate === 'agent_thought_chunk') &&
      (update.content.type !== 'text' || update.content.text.length > 0))
  const prefix: ProviderTimelineEvent[] = []
  if (turn !== undefined && context.dialect.usageEndsModelStep && advanced) {
    const { events, tasks } = context.tools.background(turn, join.join, { executeOnly: true })
    prefix.push(...events, ...context.backgroundTasks.translate(tasks, join.join))
  }
  if (
    context.dialect.structuredPlanTasks &&
    (update.sessionUpdate === 'plan' ||
      update.sessionUpdate === 'plan_update' ||
      update.sessionUpdate === 'plan_removed')
  ) {
    const key = hasStructuredPlanSteps(update)
      ? context.messages.planSnapshotKey(turn, context.running)
      : undefined
    const event = translateStructuredAcpPlanUpdate(update, turn, join.join, key)
    return event ? [...prefix, event] : prefix
  }
  switch (update.sessionUpdate) {
    case 'agent_message_chunk':
    case 'agent_thought_chunk': {
      const channel = update.sessionUpdate === 'agent_thought_chunk' ? 'reasoning' : 'assistant'
      return update.content.type === 'text'
        ? [
            ...prefix,
            {
              type: 'text.delta',
              item: context.messageKey
                ? { id: context.messageKey }
                : update.messageId
                  ? { id: acpNamedTextKey(update.messageId, channel) }
                  : { stream: update.sessionUpdate },
              channel,
              text: update.content.text,
              join: {
                ...join.join,
                ...(update.messageId
                  ? {
                      scopeItems: [
                        acpNamedTextKey(update.messageId, 'assistant'),
                        acpNamedTextKey(update.messageId, 'reasoning')
                      ]
                    }
                  : {})
              }
            }
          ]
        : [
            ...prefix,
            { type: 'provider.frame', frameKind: update.sessionUpdate, payload: update, ...join }
          ]
    }
    case 'user_message_chunk':
      // The original send already owns a journal row.
      return []
    case 'tool_call':
    case 'tool_call_update': {
      const { tools, dialect, backgroundTasks, subagents } = context
      const backgrounded = tools.backgroundTask(update, dialect, at)
      if (backgrounded) {
        return backgroundTasks.translate([backgrounded], join.join)
      }
      const events = tools.translate(update, dialect, join.join, at)
      const tool = events[0]
      const body = tool && 'body' in tool && tool.body?.kind === 'tool-call' ? tool.body : null
      const call = body ? tools.wholeCall(update.toolCallId, body) : null
      const subagentUpdates = call ? (dialect.toolSubagents?.(update, call) ?? []) : []
      // Register subagents before excluding them from background tasks.
      const subagentEvents = subagents.translate(subagentUpdates, join.join, at)
      const tasks = (call ? (dialect.toolBackgroundTasks?.(update, call) ?? []) : []).filter(
        (task) => !subagents.has(task.taskId)
      )
      return [...events, ...backgroundTasks.translate(tasks, join.join), ...subagentEvents]
    }
    case 'plan':
      return [
        {
          type: 'item.update',
          item: `plan:${turn ?? 'thread'}`,
          body: {
            kind: 'status',
            presentation: 'plan-document',
            text: update.entries
              .map(
                (entry) =>
                  `- [${entry.status === 'completed' ? 'x' : entry.status === 'in_progress' ? '~' : ' '}] ${entry.content}`
              )
              .join('\n')
          },
          ...join
        }
      ]
    case 'usage_update':
      return [...prefix, { type: 'context.usage', usage: acpWindowUsage(update, at), ...join }]
    case 'available_commands_update':
    case 'current_mode_update':
    case 'config_option_update':
    case 'session_info_update':
      // Options, commands and titles update outside the timeline.
      return []
    case 'plan_update':
    case 'plan_removed':
    case 'compaction_update':
    case 'compaction_summary_chunk':
      return [{ type: 'provider.frame', frameKind: update.sessionUpdate, payload: update, ...join }]
  }
}
