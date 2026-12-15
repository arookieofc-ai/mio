import {
  agentSessionFailureFact,
  providerDiagnostic
} from '../../../shared/agent-session/failures/agent-session-failure'
import { ANTIGRAVITY_LEVEL_SUFFIX } from '../../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-antigravity'
import { AgentSessionStartFailure } from '../../native-chat/agent-session-wire/startup/structured-agent-session-start-failure'
import type { AcpStructuredLaunch } from '../launch/acp-structured-launch-resolution'
import type { AcpStructuredConnection } from '../process/acp-structured-connection'
import {
  ACP_OPTION_WRITE_TIMEOUT_MS,
  type AcpStructuredSessionAdapterDeps
} from '../session/acp-structured-session-adapter-deps'
import { acpAuthenticationRequired } from '../turns/acp-prompt-failure'
import { writeAcpSessionOption } from './acp-session-option-write'
import type { AcpStructuredOptions } from './acp-structured-options'

type ModelChoice = { model?: string; effort?: string }

function modelId(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const id = value.trim()
  return id && id.length <= 256 && !/^MODEL_PLACEHOLDER_[A-Za-z0-9_]+$/.test(id) ? id : undefined
}

export function recordedAntigravityModel(cursor: string | undefined): ModelChoice {
  if (!cursor || cursor.length > 4096) {
    return {}
  }
  try {
    const parsed = JSON.parse(cursor)
    if (parsed?.v !== 1) {
      return {}
    }
    const model = modelId(parsed.model)
    const effort = modelId(parsed.effort)
    return model ? { model, ...(effort ? { effort } : {}) } : {}
  } catch {
    return {}
  }
}

export function antigravityModelCursor(options: AcpStructuredOptions): string | undefined {
  const { model, effort } = options.reported()
  const id = modelId(model)
  return id ? JSON.stringify({ v: 1, model: id, effort: modelId(effort) }) : undefined
}

export async function restoreAntigravityReplacementModel(input: {
  launch: AcpStructuredLaunch
  acquire: { options?: Readonly<Record<string, string>> }
  options: AcpStructuredOptions
  connection: AcpStructuredConnection
  signal: AbortSignal
  deps: Pick<AcpStructuredSessionAdapterDeps, 'optionWriteTimeoutMs'>
}): Promise<void> {
  const { launch, acquire, options, connection, signal, deps } = input
  const pinned = acquire.options ?? launch.intendedOptions
  const recorded = recordedAntigravityModel(launch.resume?.cursor)
  const raw = pinned?.model ?? recorded.model
  if (!raw) {
    return
  }

  const listed = options.read().models
  const level = ANTIGRAVITY_LEVEL_SUFFIX.exec(raw)
  const requested =
    !pinned?.model && pinned?.effort && level && !listed.some((row) => row.id === raw)
      ? `${level[1]}-${pinned.effort}`
      : raw
  const split = launch.spec.dialect.listedSelection?.(
    { model: requested, ...(pinned?.effort ? { effort: pinned.effort } : {}) },
    listed
  )
  const model = split?.model ?? requested
  const entry = listed.find((row) => row.id === model)
  const effort = split?.effort ?? pinned?.effort
  const label = entry && effort ? `${entry.label} (${effort})` : (entry?.label ?? requested)
  const unavailable = (cause?: unknown) =>
    new AgentSessionStartFailure(
      cause ?? new Error(`Antigravity could not use ${label}`),
      'never',
      agentSessionFailureFact('modelUnavailable', { detail: providerDiagnostic(label, 'log') })
    )
  if (!entry) {
    throw unavailable()
  }

  const apply = async (key: 'model' | 'effort', value: string) => {
    if (options.read().current[key] === value) {
      return
    }
    const write = options.write(key, value)
    if (!write) {
      throw unavailable()
    }
    try {
      await writeAcpSessionOption(connection, options, write, {
        key,
        value,
        agent: launch.spec.agent,
        signal,
        timeoutMs: deps.optionWriteTimeoutMs ?? ACP_OPTION_WRITE_TIMEOUT_MS
      })
    } catch (error) {
      if (
        signal.aborted ||
        connection.exited ||
        connection.closed ||
        acpAuthenticationRequired(launch.spec.dialect, error)
      ) {
        throw error
      }
      throw unavailable(error)
    }
    if (options.read().current[key] !== value) {
      throw unavailable()
    }
  }
  await apply('model', model)
  // Switching the model can replace the effort menu, so use its live choices first.
  if (effort) {
    const offered = options.offersEffort(effort)
    if (
      options.refusesEffort(effort) ||
      (!offered &&
        entry.effortsKnown !== false &&
        entry.efforts.length > 0 &&
        !entry.efforts.some((choice) => choice.value === effort))
    ) {
      throw unavailable()
    }
    if (offered) {
      await apply('effort', effort)
    }
  } else {
    const previous = launch.spec.dialect.listedSelection?.(recorded, listed)
    const lastEffort =
      recorded.model === model
        ? recorded.effort
        : previous?.model === model
          ? previous.effort
          : undefined
    if (lastEffort && options.offersEffort(lastEffort)) {
      await apply('effort', lastEffort)
    }
  }
  if (options.read().current.model !== model) {
    throw unavailable()
  }
}
