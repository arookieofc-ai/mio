import type { StructuredAgentSessionLogger } from '../../native-chat/agent-session-wire/host/structured-agent-session-logger'
import type { PiRpcResolvedLaunch } from './launch/rpc-launch-resolution'
import type { PiRpcSessionDeps, PiRpcTurnDeps } from './rpc-session-contracts'
import { PiBackgroundCompactionController } from './compaction/rpc-background-compaction'
import type { PiRpcSession } from './rpc-session'

export function closeFailedPiSession(
  session: Pick<PiRpcSession, 'close' | 'input'>,
  logger: StructuredAgentSessionLogger
): void {
  void session
    .close(false)
    .then((result) => {
      if (result.root !== 'exited' && !result.killDelivered) {
        logger.warn('Pi process exit is unverifiable', {
          scope: 'pi-stop',
          sessionId: session.input.identity.sessionId
        })
      }
    })
    .catch((cause: unknown) =>
      logger.error('Pi process cleanup failed', {
        scope: 'pi-stop',
        sessionId: session.input.identity.sessionId,
        error: cause
      })
    )
}

/** Mio has no kept Pi relays, so a session's controller never starts reattached. */
export function createPiSessionBackgroundCompaction(
  session: {
    input: { identity: { sessionId: string } }
    requestedClose: boolean
    failure?: Error
    connection: { closed: boolean }
    turns: { compaction: { running: boolean } }
  },
  launch: PiRpcResolvedLaunch,
  probeDirectory: string | null,
  deps: PiRpcSessionDeps,
  isCurrentSession: () => boolean
): PiBackgroundCompactionController {
  return new PiBackgroundCompactionController({
    launch,
    probeDirectory,
    backgroundCompaction: deps.backgroundCompaction,
    copyUnsupportedModels: deps.copyUnsupportedModels ?? new Set<string>(),
    logger: deps.logger,
    sessionId: session.input.identity.sessionId,
    isSessionLive: () =>
      !session.requestedClose &&
      !session.failure &&
      !session.connection.closed &&
      isCurrentSession(),
    isCompacting: () => session.turns.compaction.running
  })
}

export function piBackgroundCompactionTurnHooks(
  c: PiBackgroundCompactionController
): Pick<
  PiRpcTurnDeps,
  | 'onModelInForce'
  | 'onStateObserved'
  | 'onUsageObserved'
  | 'onCompactionStart'
  | 'onCompactionEnd'
  | 'onInterrupt'
> {
  return {
    onModelInForce: (model) => c.setModel(model),
    onStateObserved: (state) => c.observeState(state),
    onUsageObserved: (used, turnId) => c.observeUsage(used, turnId),
    onCompactionStart: () => c.onCompactionStart(),
    onCompactionEnd: () => c.onCompactionEnd(),
    onInterrupt: () => c.onInterrupt()
  }
}
