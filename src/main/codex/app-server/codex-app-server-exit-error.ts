import type { ManagedProviderProcess } from '../../provider-process/managed-provider-process'
import { withProviderSpawnAbsence } from '../../provider-process/provider-executable-missing'
import {
  providerExitStatusText,
  withLostProviderOutcome
} from '../../provider-process/provider-process-exit-status'
// A missing subcommand is a durable capability result; other exits remain failures of this run.
import {
  providerDiagnostic,
  withProviderDiagnostic
} from '../../../shared/agent-session/failures/agent-session-failure'
import { stderrIndicatesMissingAppServer } from './codex-app-server-capability-signal'
import { CodexAppServerUnsupportedError } from './codex-app-server-session'
import { sliceAtCodeUnitLimit } from '../../../shared/text/surrogate-safe-text-slice'

const EXIT_DETAIL_MAX_CHARS = 400

/** The transport ended. Protocol failures are Mio refusing what Codex wrote, so not an exit. */
export class CodexAppServerExitError extends Error {
  constructor(
    message: string,
    readonly protocolFailure = false,
    options?: ErrorOptions
  ) {
    super(message, options)
    this.name = 'CodexAppServerExitError'
  }
}

export function buildCodexAppServerExitError(
  stderrTail: string,
  cause?: Error,
  protocolFailure = false,
  how = ''
): Error {
  const tail = sliceAtCodeUnitLimit(stderrTail.trim(), EXIT_DETAIL_MAX_CHARS)
  // The tail is Codex's own stderr: a log, kept behind Details.
  const diagnostic = providerDiagnostic([how, tail].filter(Boolean).join('\n'), 'log')
  if (stderrIndicatesMissingAppServer(stderrTail)) {
    return withProviderDiagnostic(
      new CodexAppServerUnsupportedError(
        `codex CLI does not support the app-server subcommand: ${tail}`
      ),
      diagnostic
    )
  }
  const detail = cause ? `: ${cause.message}` : tail ? `: ${tail}` : ''
  const error = new CodexAppServerExitError(
    `codex app-server connection ended${how ? ` ${how}` : ''}${detail}`,
    protocolFailure,
    cause ? { cause } : undefined
  )
  return cause ? error : withProviderDiagnostic(error, diagnostic)
}

export function buildManagedCodexExitError(
  managed: Pick<ManagedProviderProcess, 'stderrTail' | 'spawnAbsence'> & {
    readonly exitStatus?: ManagedProviderProcess['exitStatus']
    child: Pick<ManagedProviderProcess['child'], 'outcomeLost'>
  },
  cause?: Error,
  protocolFailure = false
): Error {
  const error = buildCodexAppServerExitError(
    managed.stderrTail(),
    cause,
    protocolFailure,
    // Only the status nothing else explains: an exit Codex reported keeps its own words.
    managed.exitStatus?.ownerLost || managed.exitStatus?.relayStop
      ? providerExitStatusText(managed.exitStatus)
      : ''
  )
  return withLostProviderOutcome(
    withProviderSpawnAbsence(error, managed.spawnAbsence),
    managed.child
  )
}
