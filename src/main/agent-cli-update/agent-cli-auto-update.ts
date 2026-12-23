import { createAgentCliSchedule } from './agent-cli-schedule'
import { ReceiptHistory } from './agent-cli-receipt-history'
import {
  agentCliAutoUpdateOffer,
  cachedTarget,
  canAnnounceAgentCliAutoUpdate
} from './agent-cli-auto-update-offer'
import { allowed, consentWrite } from './agent-cli-consent'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import {
  effectiveAgentCliUpdateMode,
  isAgentCliAutoUpdateByDefault,
  type AgentCliAutoUpdateHostState,
  type AgentCliAutoUpdateState
} from '../../shared/updater/agent-cli-update-mode'
import {
  getActiveAgentCliPolicy,
  captureAgentCliPolicy
} from '../mio-profiles/cloud-auth/active-team-capabilities'
import { claudeUpdateChannel } from '../claude/managed-runtime/claude-managed-runtime'
import { isAgentCliAutoUpdateEligible } from './agent-cli-auto-update-admission'
import {
  type Receipt,
  saveReceipt,
  installKey,
  releaseAgentCliReservation,
  canRecordAgentCliAttempt,
  readAgentCliAutoUpdateAttempt,
  recordAgentCliAutoUpdateAttempt,
  reconcileAgentCliAutoUpdateAttempts
} from './agent-cli-auto-update-attempts'
import { runAgentCliUpdate } from './agent-cli-update-service'
import { notifyAgentCliUpdateFinished as announce } from './agent-cli-update-events'

type Fence = ReturnType<typeof captureAgentCliPolicy>

export function createAgentCliAutoUpdate(
  store: Pick<RuntimeStore, 'getSettings' | 'onSettingsChanged'> & {
    getOnboarding?: RuntimeStore['getOnboarding']
  },
  busy: () => boolean,
  notify: (state: AgentCliAutoUpdateHostState) => void
) {
  let current: AgentCliAutoUpdateHostState = { agent: 'claude', status: 'idle', showCard: false }
  const emit = (state: AgentCliAutoUpdateState) => {
    current = { ...state, showCard: false }
    notify(current)
  }
  let controller: AbortController | undefined
  const history = new ReceiptHistory()
  let started = false
  let recovery: Promise<void> | undefined
  let disposed = false
  const automatic = (fence: Fence) =>
    !disposed &&
    history.current() &&
    !consentWrite(store) &&
    effectiveAgentCliUpdateMode(store.getSettings(), getActiveAgentCliPolicy()) === 'auto' &&
    allowed(fence)
  const queued = () => (started ? undefined : controller)
  let cardRevision = 0
  const refreshShowCard = async () => {
    const revision = ++cardRevision
    const settings = store.getSettings()
    const fence = captureAgentCliPolicy()
    const eligible = () =>
      current.status === 'idle' &&
      !busy() &&
      !started &&
      automatic(fence) &&
      isAgentCliAutoUpdateByDefault(store.getSettings()) &&
      store.getOnboarding?.().closedAt != null &&
      getActiveAgentCliPolicy() === 'member'
    const showCard =
      eligible() && (await canAnnounceAgentCliAutoUpdate(settings).catch(() => false)) && eligible()
    if (!disposed && revision === cardRevision && current.showCard !== showCard) {
      current = { ...current, showCard }
      notify(current)
    }
  }
  const check = async (fence = captureAgentCliPolicy()) => {
    await refreshShowCard()
    return evaluate(fence)
  }
  const reset = () => {
    cardRevision++
    if (!started) {
      emit({ agent: 'claude', status: 'idle' })
    }
  }
  const schedule = createAgentCliSchedule(store, automatic, busy, check, queued, reset, recover)

  function recover() {
    recovery ??= reconcileAgentCliAutoUpdateAttempts(history).catch((error) => {
      recovery = undefined
      throw error
    })
    return history.resume?.() ?? recovery
  }

  async function evaluate(fence: Fence) {
    const authorized = () => !disposed && automatic(fence)
    if (!authorized() || controller) {
      return
    }
    let row: Receipt | undefined
    controller = new AbortController()
    const { signal } = controller
    try {
      await recover()
      if (signal.aborted || busy() || !authorized()) {
        return
      }
      const eligible = await agentCliAutoUpdateOffer(store.getSettings())
      if (!eligible || signal.aborted || !authorized()) {
        return
      }
      const { candidate, cli, targetVersion } = eligible
      const channel = await claudeUpdateChannel(cli.env)
      const install = { root: history.root, program: cli.program, channel }
      const valid = () =>
        !signal.aborted &&
        authorized() &&
        !busy() &&
        store.getSettings() === eligible.settings &&
        cachedTarget() === targetVersion
      const attempt = {
        outcome: 'pending' as const,
        highestTargetVersion: targetVersion,
        attemptedAt: Date.now(),
        noticeShown: false
      }
      const previous = await readAgentCliAutoUpdateAttempt(install)
      if (!valid()) {
        return
      }
      if (!canRecordAgentCliAttempt(previous, attempt)) {
        return
      }
      row = history.scheduled(targetVersion)
      row.installKey = installKey(install)
      row.attemptedAt = attempt.attemptedAt
      row.outcome = 'pending'
      const accepted = await saveReceipt(row, false, undefined, history)
      if (accepted.outcome !== 'pending') {
        return
      }
      if (!valid()) {
        return
      }
      let reserved = false
      const result = await runAgentCliUpdate('claude', eligible.settings, {
        valid,
        cli,
        targetVersion,
        signal,
        admit: async (current, installedVersion) => {
          if (
            !valid() ||
            (await claudeUpdateChannel(current.env)) !== install.channel ||
            !(await isAgentCliAutoUpdateEligible({
              ...candidate,
              cli: current,
              installedVersion
            })) ||
            !valid()
          ) {
            return false
          }
          reserved = await recordAgentCliAutoUpdateAttempt(install, attempt, undefined, {
            shouldPublish: valid,
            signal
          })
          return reserved && valid()
        },
        onStart: () => {
          started = true
          emit({ agent: 'claude', status: 'running', targetVersion })
        }
      }).catch(() => ({ ok: false as const, output: 'Update failed' }))
      if (reserved && !started) {
        await releaseAgentCliReservation(install, attempt, previous)
      } else if (started) {
        const outcome = result.ok ? 'succeeded' : 'failed'
        const detail =
          !result.ok && result.output === "Couldn't verify update" ? result.output : 'Update failed'
        const update = { agent: 'claude' as const, targetVersion }
        let recorded = false
        const terminal: Receipt = { ...row, outcome }
        const code = detail === 'Update failed' ? 'install' : 'verification'
        const failure = result.ok ? undefined : code
        const info = { previousVersion: eligible.installedVersion, failure } as const
        await history.persist(async () => {
          recorded ||= await recordAgentCliAutoUpdateAttempt(install, { ...attempt, outcome })
          return recorded && saveReceipt(terminal, false, undefined, history, info)
        })
        if (!disposed && allowed(fence)) {
          emit(
            result.ok ? { ...update, status: 'succeeded' } : { ...update, status: 'failed', detail }
          )
        } else if (!disposed) {
          emit({ agent: 'claude', status: 'idle' })
        }
      }
    } catch (error) {
      if (started && !disposed) {
        emit({ agent: 'claude', status: 'idle' })
      }
      if (!signal.aborted) {
        console.warn('[agent-cli-update] Automatic update deferred', error)
      }
    } finally {
      try {
        if (!started && row?.outcome === 'pending') {
          // A check asked while it held the CLI may have had no read to answer with.
          await saveReceipt(row, false, undefined, history, 'remove').then(() => announce('claude'))
        }
      } finally {
        controller = undefined
        started = false
      }
    }
    return undefined
  }

  return {
    ...schedule,
    installing: () => started,
    refreshShowCard,
    dispose: () => {
      disposed = true
      schedule.dispose()
    }
  }
}
