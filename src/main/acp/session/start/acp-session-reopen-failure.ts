import { z } from 'zod'
import { hasReachedAppVersion } from '../../../../shared/app-lifecycle/identity/app-version'
import { withTimeoutResult } from '../../../../shared/concurrency/promise-timeout-fallback'
import { waitForPromiseWithSignal } from '../../../../shared/concurrency/abort-signal-reason'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { AgentSessionStartFailure } from '../../../native-chat/agent-session-wire/startup/structured-agent-session-start-failure'
import { AgentSessionAcquisitionRefusal } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { agentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import type { AgentSessionProviderHandleLink } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { ProviderTimelineEvent } from '../../../native-chat/agent-session-timeline/provider-timeline-event'
import {
  AcpAgentError,
  acpAuthRequiredError,
  AcpAuthRequiredError,
  AcpRpcError,
  temporaryAcpProviderAnswer
} from '../../transport/acp-errors'
import type { AcpDialect, AcpSavedModelProbe } from '../../acp-dialects/acp-dialect'
import type { InitializeResponse } from '../../generated/acp-protocol.generated'
import type { AcpStructuredOptions } from '../../options/acp-structured-options'
import type { AcpStructuredConnection } from '../../process/acp-structured-connection'
import type { AcpStructuredLaunch } from '../../launch/acp-structured-launch-resolution'
import { providerRequestTimeoutOf } from '../../../provider-process/provider-request-timeout'

const ACP_RESOURCE_NOT_FOUND = -32002
// Without a `cwd`, OpenCode 2.x lists every folder's sessions.
const sessionListPage = lazyZodSchema(() =>
  z.object({
    sessions: z.array(z.looseObject({ sessionId: z.string(), cwd: z.string() })),
    nextCursor: z.string().nullish()
  })
)
export const ACP_REOPEN_FAILED = 'ACP agent could not reopen its saved session; starting a new one'

const SAVED_MODEL_PROBE_TIMEOUT_MS = 5_000
export function createAcpSavedModelProbe(input: {
  dialect: AcpDialect
  connection: Pick<AcpStructuredConnection, 'prompt' | 'subscribe' | 'cancel'>
  options: Pick<AcpStructuredOptions, 'commandReply'>
  initialized: InitializeResponse
  launchVersion?: string | null
  replacementSessionId: string
  signal: AbortSignal
  assertStarting: () => void
  timeoutMs?: number
}): AcpSavedModelProbe {
  const {
    dialect,
    connection,
    options,
    initialized,
    replacementSessionId,
    signal,
    assertStarting
  } = input
  const timeoutMs = Math.min(
    input.timeoutMs ?? SAVED_MODEL_PROBE_TIMEOUT_MS,
    SAVED_MODEL_PROBE_TIMEOUT_MS
  )
  return async (selector) => {
    const modelCommand = dialect.modelCommand
    const requiredVersion = modelCommand?.probesSavedModelFrom
    const version = initialized.agentInfo?.version.trim() || input.launchVersion
    if (
      !modelCommand ||
      !requiredVersion ||
      !version ||
      !hasReachedAppVersion(version, requiredVersion)
    ) {
      return undefined
    }
    assertStarting()
    let replyText = ''
    let settled = false
    options.commandReply = ''
    const unsubscribe = connection.subscribe((event) => {
      if (
        settled ||
        event.kind !== 'known' ||
        event.notification.sessionId !== replacementSessionId
      ) {
        return
      }
      const { update } = event.notification
      if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
        replyText += update.content.text
      }
    })
    const finishCapture = (): void => {
      if (!settled) {
        settled = true
        unsubscribe()
      }
    }
    const onAbort = (): void => {
      void connection.cancel().catch(() => undefined)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      const prompt = connection.prompt([{ type: 'text', text: modelCommand.text(selector) }])
      const result = await waitForPromiseWithSignal(withTimeoutResult(prompt, timeoutMs), signal)
      assertStarting()
      if (!result.ok) {
        void connection.cancel().catch(() => undefined)
        return 'inconclusive'
      }
      if (result.value.stopReason !== 'end_turn' || !replyText.trim()) {
        return 'inconclusive'
      }
      return modelCommand.reply(replyText)
    } finally {
      signal.removeEventListener('abort', onAbort)
      finishCapture()
      options.commandReply = null
    }
  }
}

export async function failKeepingSavedAcpSession(
  reason: 'keep' | 'signedOut',
  refusal: AcpAgentError,
  connection: Pick<AcpStructuredConnection, 'closeSession'>,
  initialized: InitializeResponse,
  replacementSessionId: string
): Promise<never> {
  if (initialized.agentCapabilities?.sessionCapabilities?.close != null) {
    // OMP deletes a never-prompted session only on session/close, not when its process ends.
    await connection.closeSession(replacementSessionId, 2_000).catch(() => undefined)
  }
  throw reason === 'signedOut'
    ? acpAuthRequiredError(refusal, initialized.authMethods)
    : new AgentSessionStartFailure(refusal, 'never')
}

export async function acpReopenTakeover(
  error: unknown,
  resume: NonNullable<AcpStructuredLaunch['resume']>,
  start: { over: boolean; now: number; warn: (fields: { scope: string; error: unknown }) => void }
): Promise<Pick<AgentSessionProviderHandleLink, 'supersedesKey' | 'replaces'>> {
  if (temporaryAcpProviderAnswer(error)) {
    // Restore already spent its retry budget; an explicit retry gets a fresh flight.
    throw new AgentSessionStartFailure(error, 'never')
  }
  // A replacement session cannot resolve sign-in failure, a typed refusal, a missed deadline or an
  // abandoned start; its own answer would replace the failure the user must see.
  if (
    error instanceof AcpAuthRequiredError ||
    (error instanceof AgentSessionAcquisitionRefusal &&
      error.reason === 'antigravityAuthUnreachable') ||
    providerRequestTimeoutOf(error) ||
    start.over
  ) {
    throw error
  }
  if (
    error instanceof AcpRpcError &&
    error.code === ACP_RESOURCE_NOT_FOUND &&
    (await resume.mayBeUnsaved())
  ) {
    return { supersedesKey: resume.key }
  }
  start.warn({ scope: 'acp-restore-failed', error })
  return { replaces: { key: resume.key, reason: 'restore-failed', replacedAt: start.now } }
}

/** The folder the agent now keeps a session in that it refused to reopen from `cwd`; null when it
 *  did not refuse for that reason or no longer lists the session elsewhere. */
export async function acpSessionOtherFolder(
  error: unknown,
  sessionId: string,
  cwd: string,
  input: {
    dialect: AcpDialect
    initialized: InitializeResponse
    connection: Pick<AcpStructuredConnection, 'listSessions'>
    assertStarting: () => void
  }
): Promise<string | null> {
  if (
    !(error instanceof AcpAgentError) ||
    !input.dialect.sessionInOtherFolder?.(error, sessionId, cwd)
  ) {
    return null
  }
  const listed = await acpListedSessionFolder(sessionId, input)
  return listed === cwd ? null : listed
}

/** The folder the agent lists a session in; null when it cannot list sessions or lists no such one. */
export async function acpListedSessionFolder(
  sessionId: string,
  input: {
    initialized: InitializeResponse
    connection: Pick<AcpStructuredConnection, 'listSessions' | 'kept'>
    assertStarting: () => void
  }
): Promise<string | null> {
  // A kept agent still runs the session where it is; nothing moved.
  if (
    input.connection.kept ||
    input.initialized.agentCapabilities?.sessionCapabilities?.list == null
  ) {
    return null
  }
  let cursor: string | undefined
  do {
    const page = sessionListPage.parse(
      await input.connection.listSessions(cursor ? { cursor } : {})
    )
    input.assertStarting()
    const listed = page.sessions.find((session) => session.sessionId === sessionId)
    if (listed) {
      return listed.cwd
    }
    cursor = page.nextCursor ?? undefined
  } while (cursor)
  return null
}

export function acpSessionNotRestoredItem(lostKey: string): string {
  return `session-not-restored:${lostKey}`
}

export function acpSessionNotRestoredRow(
  lostKey: string,
  providerSessionId: string,
  agentName: string
): ProviderTimelineEvent[] {
  return [
    {
      type: 'item.update',
      item: acpSessionNotRestoredItem(lostKey),
      lossWarning: true,
      body: {
        kind: 'status',
        tone: 'warning',
        ...agentSessionFailureWords(agentSessionFailureFact('sessionNotRestored'), {
          surface: 'row',
          agentName
        })
      },
      join: { thread: providerSessionId }
    }
  ]
}
