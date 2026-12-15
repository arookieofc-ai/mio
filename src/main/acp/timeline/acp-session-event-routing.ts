import type { AcpStructuredSessionAdapterDeps } from '../session/acp-structured-session-adapter-deps'
import type { AcpSessionEvent } from '../protocol/acp-session-events'
import type { SessionUpdate } from '../generated/acp-protocol.generated'
import { acpWithCurrentMode } from '../options/acp-select-choices'
import { absorbsAcpModelCommandOutput } from '../turns/acp-model-command'
import type { AcpStructuredSession } from '../session/acp-structured-session-contract'
import { asReattachHistory } from '../history/acp-reattach-history'

/** Updates that change the session's options, each of which reports them to the chat. */
function reportsAcpOptions(update: SessionUpdate): boolean {
  return (
    update.sessionUpdate === 'config_option_update' ||
    update.sessionUpdate === 'current_mode_update'
  )
}

export function reportAcpReadySessionUpdate(
  session: AcpStructuredSession,
  event: AcpSessionEvent,
  onEvent: AcpStructuredSessionAdapterDeps['onEvent'],
  steeringChanged: boolean
): void {
  if (
    event.kind !== 'known' ||
    event.notification.sessionId !== session.lane.translator.providerSessionId
  ) {
    return
  }
  if (!reportsAcpOptions(event.notification.update) && !steeringChanged) {
    return
  }
  const { options, sessionId, fence, acquisitionGeneration, permissionModes } = session
  if (event.notification.update.sessionUpdate === 'config_option_update' && options.writing === 0) {
    void session.modelResume?.sync()
  }
  onEvent?.({
    type: 'options-reported',
    sessionId,
    fence,
    acquisitionGeneration,
    reportedOptions: options.observedCurrent(permissionModes),
    ...(options.dialect.steerCommand
      ? { steering: options.hasSteerCommand ? ('inject' as const) : ('queue' as const) }
      : {}),
    catalogListing: { models: options.read().models }
  })
}

/** Update options before journaling so synchronous reads see the latest frame. */
export function routeAcpSessionEvent(
  session: Pick<AcpStructuredSession, 'lane' | 'options'>,
  event: AcpSessionEvent,
  at: number,
  reattaching = false
): boolean {
  let steeringChanged = false
  if (
    event.kind === 'known' &&
    event.notification.sessionId === session.lane.translator.providerSessionId
  ) {
    const { update } = event.notification
    const receipt = !reattaching ? session.options.steerReceipt : undefined
    if (
      receipt &&
      update.sessionUpdate === 'agent_message_chunk' &&
      update.content.type === 'text' &&
      (update.content.text === receipt || update.content.text === `${receipt}\n`)
    ) {
      session.options.steerReceipt = undefined
      return false
    }
    if (update.sessionUpdate === 'available_commands_update') {
      steeringChanged = session.options.adoptCommands(update.availableCommands)
    } else if (update.sessionUpdate === 'config_option_update') {
      session.options.adoptConfigOptions(update.configOptions)
    } else if (update.sessionUpdate === 'current_mode_update') {
      // A mode the agent switched to itself, e.g. after an approval that allows every edit.
      session.options.adoptConfigOptions(
        acpWithCurrentMode(session.options.configOptions, update.currentModeId)
      )
    }
  }
  if (absorbsAcpModelCommandOutput(session.options, event)) {
    return steeringChanged
  }
  const { translator } = session.lane
  session.lane.apply(
    reattaching
      ? translator.notification(
          'session/update',
          asReattachHistory(event.kind === 'known' ? event.notification : event.raw),
          at
        )
      : translator.sessionEvent(event, at)
  )
  return steeringChanged
}
