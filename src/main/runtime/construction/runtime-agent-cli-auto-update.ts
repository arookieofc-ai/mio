import { supportsAgentCliAutoUpdate } from '../host-runtime-capabilities'
import type { createAgentCliAutoUpdate } from '../../agent-cli-update/agent-cli-auto-update'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { structuredAgentSessionHostRefusal } from '../agent-session/installation/structured-agent-session-host-refusal'
import { subscribeSystemPowerLifecycle } from '../../power/system-power-lifecycle'
import { structuredAgentIdle } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { MioRuntimeService } from '../mio-runtime'
import type { AgentCliAutoUpdateHostState } from '../../../shared/updater/agent-cli-update-mode'
import type { RuntimeStore } from './runtime-store-contract'
import {
  AGENT_CLI_AUTO_UPDATE_FIRST_DAY_MS,
  nextAgentCliAutoUpdateDefault,
  pendingAgentCliAutoUpdateDefault
} from '../../../shared/updater/agent-cli-update-mode'

type Runner = ReturnType<typeof createAgentCliAutoUpdate>
type Service = {
  dispose: () => void
  activate: () => Promise<void>
  loaded?: Runner
  state: AgentCliAutoUpdateHostState
  subscribe: (listener: (state: AgentCliAutoUpdateHostState) => void) => () => void
}
const services = new WeakMap<MioRuntimeService, Service>()

export function disposeAgentCliAutoUpdate(runtime: MioRuntimeService): void {
  services.get(runtime)?.dispose()
  services.delete(runtime)
}

/** Turns auto-update on by default when it is due, holding one timer only during a first day. */
export function followAgentCliAutoUpdateDefault(
  store: Pick<
    RuntimeStore,
    'getSettings' | 'updateSettings' | 'getOnboarding' | 'onOnboardingChanged'
  >,
  installedVersion: string
) {
  let timer: NodeJS.Timeout | undefined
  let stopResume: (() => void) | undefined
  let stopOnboarding: (() => void) | undefined
  const dispose = () => {
    clearTimeout(timer)
    stopResume?.()
    stopOnboarding?.()
    timer = undefined
    stopResume = undefined
    stopOnboarding = undefined
  }
  const settle = () => {
    const now = Date.now()
    const onboardingOpen =
      store.getOnboarding?.().closedAt === null || store.getOnboarding === undefined
    const next = nextAgentCliAutoUpdateDefault(
      store.getSettings(),
      onboardingOpen,
      installedVersion,
      now
    )
    if (next) {
      store.updateSettings?.({ agentCliAutoUpdateDefault: next }, { notifyListeners: true })
    }
    const pending = pendingAgentCliAutoUpdateDefault(store.getSettings())
    if (!pending) {
      return dispose()
    }
    clearTimeout(timer)
    timer = undefined
    if (pending.startsAt > now) {
      const wait = Math.min(pending.startsAt - now, AGENT_CLI_AUTO_UPDATE_FIRST_DAY_MS)
      timer = setTimeout(settle, wait).unref()
    }
    if (!stopResume) {
      let subscribed = false
      stopResume = subscribeSystemPowerLifecycle({
        onSuspend: () => {},
        onResume: () => {
          if (subscribed) {
            settle()
          }
        }
      })
      subscribed = true
    }
    stopOnboarding ??= store.onOnboardingChanged?.((onboarding) => {
      if (onboarding.closedAt !== null) {
        settle()
      }
    })
  }
  return { settle, dispose }
}

function appVersion(): string {
  try {
    return getAppEnvironment().getVersion()
  } catch {
    return process.env.MIO_APP_VERSION ?? '0.0.0-dev'
  }
}

export function agentCliAutoUpdateService(runtime: MioRuntimeService): Service {
  const existing = services.get(runtime)
  if (existing) {
    return existing
  }
  let disposed = false
  let activated = false
  let recovered = false
  const listeners = new Set<(state: AgentCliAutoUpdateHostState) => void>()
  const store = runtime.requireStore()
  const byDefault = followAgentCliAutoUpdateDefault(store, appVersion())
  let starting: Promise<void> | undefined
  const busy = () =>
    !activated || !structuredAgentIdle('claude', recovered) || runtime.hasLocalAgentPty('claude')
  const start = async () => {
    const outcome = await runtime.structuredAgentSessionLaunchContinuation.continued
    await outcome.goneCut
    recovered =
      !outcome.cutUnknown || (outcome.noHost === true && !structuredAgentSessionHostRefusal())
    const { createAgentCliAutoUpdate } =
      await import('../../agent-cli-update/agent-cli-auto-update')
    if (disposed) {
      return
    }
    const runner = createAgentCliAutoUpdate(store, busy, (state) => {
      service.state = state
      for (const listener of listeners) {
        listener(state)
      }
    })
    service.loaded = runner
    activated = true
    await runner.activate()
  }
  const service: Service = {
    dispose: () => {
      disposed = true
      byDefault.dispose()
      listeners.clear()
      service.loaded?.dispose()
    },
    state: { agent: 'claude', status: 'idle', showCard: false },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    activate: async () => {
      if (disposed || !runtime.isLocalDesktopHost() || !supportsAgentCliAutoUpdate()) {
        return
      }
      byDefault.settle()
      starting ??= start().catch((error) => {
        service.loaded?.dispose()
        service.loaded = undefined
        activated = false
        starting = undefined
        throw error
      })
      await starting
    }
  }
  services.set(runtime, service)
  return service
}
