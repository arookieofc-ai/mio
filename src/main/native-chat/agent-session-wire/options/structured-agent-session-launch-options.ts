// Apply bot-level launch options to existing structured sessions using native chat's option path.
import {
  buildLaunchOptionsPatch,
  shallowOptionsEqual,
  type LaunchOptionsStageTarget
} from '../../../runtime/agent-session/records/agent-session-record-options'
import type { AgentSessionChangeOrigin } from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import { STRUCTURED_LAUNCH_SEED_OPTION_IDS } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import { unpickedFastModeIsOff } from '../../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import type { StructuredAgentSessionMutationContext } from '../operations/structured-agent-session-mutation-context'
import { resolveSwitchModelDisplayLabel } from '../operations/structured-agent-session-provider-handoff'
import { isExternalStagedTarget } from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import { hostStructuredAgentSessionCurrentWork } from '../observations/structured-agent-session-host-current-work'
import { readHostStructuredAgentSessionWork } from '../observations/structured-agent-session-read-work'
import { confirmIdleStructuredAgentSessionOption } from './structured-agent-session-idle-option'
import {
  beginChildResetUpdate,
  childResetKeys,
  pruneResolvedKeys,
  readPreClearMessageIds,
  recordPreClearMessageIds,
  sessionClearedOptions
} from './structured-agent-session-launch-reset'

const LAUNCH_SEED_KEY_SET: ReadonlySet<string> = new Set(STRUCTURED_LAUNCH_SEED_OPTION_IDS)
const pendingSync = new Map<string, { syncId: number; input: LaunchOptionsInput }>()
let nextSyncId = 0
type LaunchOptionsContext = StructuredAgentSessionMutationContext
export type LaunchOptionsInput = {
  provider: string
  options: Readonly<Record<string, string>>
  previousOptions?: Readonly<Record<string, string>>
  changedBy?: AgentSessionChangeOrigin
  stageTargets?: readonly LaunchOptionsStageTarget[]
}

const warnSync = (
  ctx: LaunchOptionsContext,
  msg: string,
  sessionId: string,
  error: unknown,
  scope = 'bot-launch-sync'
) => ctx.deps.logger.warn(msg, { scope, sessionId, error })

const readEligibleRecord = (
  store: LaunchOptionsContext['deps']['store'],
  id: string,
  provider: string
) =>
  store.deletedChats.hasSession(id) || store.isSessionUnreadable(id)
    ? null
    : ((r) => (r?.provider === provider ? r : null))(store.getRecord(id))

function computeNextLaunchOptions(
  previous: Readonly<Record<string, string>>,
  provider: string,
  def: { restingOptions: { acceptsKey: (key: string) => boolean } },
  { options, previousOptions: prevLaunch }: LaunchOptionsInput
) {
  const accepts = (key: string) => def.restingOptions.acceptsKey(key)
  const nextModel = options.model !== undefined && accepts('model') ? options.model : undefined
  const modelCleared = prevLaunch?.model !== undefined && nextModel === undefined
  const modelChanged = nextModel !== undefined && nextModel !== previous.model
  const nextOptions = Object.fromEntries(
    Object.entries(previous).filter(([key]) => !LAUNCH_SEED_KEY_SET.has(key))
  )
  const clearedKeys: string[] = []
  const fastHandledInPlace = unpickedFastModeIsOff(provider) && accepts('fastMode')
  for (const key of STRUCTURED_LAUNCH_SEED_OPTION_IDS) {
    const next = options[key] !== undefined && accepts(key) ? options[key] : undefined
    const wasPinned = prevLaunch ? prevLaunch[key] !== undefined : previous[key] !== undefined
    if (next !== undefined) {
      nextOptions[key] = next
    } else if (wasPinned || (key !== 'model' && (modelCleared || modelChanged))) {
      if (previous[key] !== undefined && !(key === 'fastMode' && fastHandledInPlace)) {
        clearedKeys.push(key)
      }
    } else if (previous[key] !== undefined) {
      nextOptions[key] = previous[key]
    }
  }
  return shallowOptionsEqual(previous, nextOptions)
    ? null
    : { nextOptions, clearedKeys, fastHandledInPlace }
}

async function applySingleLaunchOptions(
  context: LaunchOptionsContext,
  sessionId: string,
  input: LaunchOptionsInput,
  syncId = (nextSyncId += 1),
  attempt = 0
): Promise<boolean> {
  if (attempt === 0) {
    // Carry a superseded sync's baseline so unpinned keys are not dropped.
    const older = pendingSync.get(sessionId)?.input
    if (older) {
      const { previousOptions: mine, ...rest } = input
      input =
        older.previousOptions && mine
          ? { ...rest, previousOptions: { ...older.previousOptions, ...mine } }
          : rest
    }
    pendingSync.set(sessionId, { syncId, input })
  }
  let deferred = false
  try {
    return await context.serialize(sessionId, async () => {
      if (pendingSync.get(sessionId)?.syncId !== syncId) {
        return false
      }
      const flight = context.startFlights.get(sessionId)
      if (flight) {
        if (attempt < 3) {
          deferred = true
          // Never hold bots.update on a slow/hung start; re-apply once the flight settles.
          const retry = flight.outcome
            .catch(() => {})
            .then(() =>
              pendingSync.get(sessionId)?.syncId === syncId
                ? applySingleLaunchOptions(context, sessionId, input, syncId, attempt + 1)
                : false
            )
            .catch((e: unknown) => warnSync(context, 'deferred launch sync failed', sessionId, e))
          void context.trackProviderOperation?.(retry)
        } else {
          warnSync(context, 'launch sync dropped after max retries', sessionId, 'start-flight-busy')
        }
        return false
      }
      const { store, adapter, agents, logger } = context.deps
      const raw = readEligibleRecord(store, sessionId, input.provider)
      const atRest = raw?.lease.claimStatus === 'released' && raw.lease.ownerProcess === null
      const record = raw && (atRest || raw.lease.claimStatus === 'live') ? raw : null
      const def = record ? agents.definition(record.provider) : undefined
      const previous = record?.options ?? {}
      const computed =
        record && def ? computeNextLaunchOptions(previous, record.provider, def, input) : null
      if (!record || !computed) {
        return false
      }
      const { nextOptions, clearedKeys, fastHandledInPlace } = computed
      const fence = record.lease.runtimeFence
      const session = context.sessions.get(sessionId)
      const preClearIds =
        session && clearedKeys.length > 0 ? await readPreClearMessageIds(session) : null
      // Mark live child before store write so delayed options-reported cannot re-seed cleared keys.
      const rollbackChild = beginChildResetUpdate(
        session?.child,
        nextOptions,
        clearedKeys,
        fastHandledInPlace
      )
      const persist = (options: Record<string, string>) =>
        store.replaceSessionOptions({ sessionId, fence, options, now: context.now() })
      const label = resolveSwitchModelDisplayLabel.bind(null, context.deps)
      const meta = { now: context.now(), by: input.changedBy, label }
      try {
        await store.replaceSessionOptions(await buildLaunchOptionsPatch(record, nextOptions, meta))
      } catch (error) {
        rollbackChild?.()
        throw error
      }
      if (session) {
        const modelChanged = Boolean(nextOptions.model && nextOptions.model !== previous.model)
        if (modelChanged) {
          adapter.noteModelPick?.({ sessionId, fence })
        }
        const existing = sessionClearedOptions.get(session)
        if (existing && pruneResolvedKeys(existing.keys, nextOptions, fastHandledInPlace)) {
          sessionClearedOptions.delete(session)
        }
        if (preClearIds) {
          recordPreClearMessageIds(session, clearedKeys, preClearIds)
        }
        const nextModel = modelChanged ? nextOptions.model : undefined
        const child = session.child
        if (
          nextModel &&
          child?.phase === 'ready' &&
          !child.close &&
          child.fence === fence &&
          !childResetKeys.get(child)?.size &&
          adapter.canSetOptionWhileIdle?.({ sessionId, fence, key: 'model', value: nextModel }) ===
            true
        ) {
          const wh = { store, sessions: context.sessions }
          const confirming = confirmIdleStructuredAgentSessionOption(
            context,
            {
              sessionId,
              journal: session.journal,
              fence,
              currentWork: () => hostStructuredAgentSessionCurrentWork(wh, sessionId),
              readWork: (op) => readHostStructuredAgentSessionWork(wh, sessionId, op),
              adapter,
              agents,
              agent: record.provider,
              logger,
              persistedOptions: nextOptions,
              persistOptions: (options) => persist(options).then(() => undefined),
              resolvedBy: 'bot-launch-sync',
              publish: () => context.publish(sessionId, session.journal),
              now: context.now
            },
            { key: 'model', value: nextModel }
          )
          void context.trackProviderOperation?.(confirming)
          void confirming.catch((e) =>
            warnSync(context, 'idle session metadata confirm failed', sessionId, e, 'idle-option')
          )
        }
      }
      context.publishWorkChanged(sessionId)
      return true
    })
  } finally {
    if (!deferred && pendingSync.get(sessionId)?.syncId === syncId) {
      pendingSync.delete(sessionId)
    }
  }
}

export async function applyStructuredAgentSessionLaunchOptionsBatch(
  context: LaunchOptionsContext,
  sessionIds: readonly string[],
  input: LaunchOptionsInput
): Promise<void> {
  const { store } = context.deps
  for (const { sessionId, targetSelection } of input.stageTargets ?? []) {
    await context
      .serialize(sessionId, async () => {
        const record = store.getRecord(sessionId)
        if (!record || store.deletedChats.hasSession(sessionId)) {
          return
        }
        if (record.stagedTargetSelection && !isExternalStagedTarget(record.stagedTargetSelection)) {
          return
        }
        const target = targetSelection?.agent !== record.provider ? targetSelection : null
        const modelLabel =
          target &&
          (await resolveSwitchModelDisplayLabel(
            context.deps,
            target.agent,
            target.options?.model,
            undefined,
            record.launchDirectory
          ))
        await store.updateRecord(sessionId, {
          kind: 'staged-target-selection',
          targetSelection: target
            ? {
                ...target,
                ...(modelLabel ? { modelLabel } : {}),
                ...(input.changedBy ? { changedBy: input.changedBy } : {})
              }
            : null,
          dismissedAt: null,
          now: context.now()
        })
        context.publishWorkChanged(sessionId)
      })
      .catch((error: unknown) => warnSync(context, 'staging bot target failed', sessionId, error))
  }
  for (const id of sessionIds) {
    await applySingleLaunchOptions(context, id, input).catch((error: unknown) =>
      warnSync(context, 'applying bot launch options failed', id, error)
    )
  }
}
