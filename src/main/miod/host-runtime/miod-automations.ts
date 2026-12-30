import type { Store } from '../../persistence/loading-store/store'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import { createRuntimeAutomationService } from '../../automations/runtime-automation-service'
import type { MiodUsageClients } from './miod-usage-service'
import { isFinalAutomationRunStatus } from '../../../shared/automations/history/automation-run'
import { bindMiodStopAutomationScheduler } from '../host-lifecycle/managed-stop/miod-managed-stop-admission'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { createQaService, type QaService } from '../../automations/qa/qa-service'
import {
  createRuntimeQaEffects,
  type RuntimeQaEffects
} from '../../automations/qa/runtime-qa-effects'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import type { BackendServiceCleanup } from '../../backend/service-composition'

type AutomationStore = Pick<Store, 'listAutomations' | 'listAutomationRuns'>

const QA_SYNC_ACTIVE_INTERVAL_MS = 60_000
const QA_SYNC_IDLE_INTERVAL_MS = 10 * 60_000

let runningQaService: QaService | null = null

export function startMiodAutomations(
  runtime: MioRuntimeService,
  store: Store,
  usage: MiodUsageClients,
  registerCleanup: (cleanup: BackendServiceCleanup) => void
): void {
  const qaEffects = createRuntimeQaEffects({ runtime })
  let qaSyncTimer: ReturnType<typeof setTimeout> | undefined
  let qaSyncInFlight = false
  let qaSyncStopped = false
  const qaReady = createQaService({
    userDataPath: getAppEnvironment().getPath('userData'),
    effects: qaEffects
  }).then(async (qa) => {
    await qa.start()
    registerWaitingQaRuns(qa, qaEffects)
    const syncWaitingRuns = async (): Promise<boolean> => {
      if (qaSyncInFlight) {
        return false
      }
      qaSyncInFlight = true
      let hadWaitingRuns = false
      try {
        const waitingRuns = qa.engine.store.waiting()
        hadWaitingRuns = waitingRuns.length > 0
        for (const run of waitingRuns) {
          try {
            await qa.engine.sync(run)
          } catch (error) {
            console.warn('[qa] feedback sync failed:', error)
          }
        }
        await qa.engine.drain()
      } finally {
        qaSyncInFlight = false
      }
      return hadWaitingRuns
    }
    let nextSyncDelayMs = QA_SYNC_ACTIVE_INTERVAL_MS
    const scheduleSync = (): void => {
      if (qaSyncStopped) {
        return
      }
      qaSyncTimer = setTimeout(() => {
        qaSyncTimer = undefined
        void syncWaitingRuns().then((hadWaitingRuns) => {
          nextSyncDelayMs = hadWaitingRuns ? QA_SYNC_ACTIVE_INTERVAL_MS : QA_SYNC_IDLE_INTERVAL_MS
          scheduleSync()
        })
      }, nextSyncDelayMs)
    }
    runningQaService = qa
    runtime.setQaService(qa)
    void syncWaitingRuns().then((hadWaitingRuns) => {
      nextSyncDelayMs = hadWaitingRuns ? QA_SYNC_ACTIVE_INTERVAL_MS : QA_SYNC_IDLE_INTERVAL_MS
      scheduleSync()
    })
    return qa
  })
  void qaReady.catch((error: unknown) => {
    console.warn('[qa] service failed to start; automations continue without QA:', error)
  })
  const service = createRuntimeAutomationService({
    store,
    runtime,
    ...usage,
    allowRemoteHostScheduling: true,
    onRunCompleted: (run) =>
      qaReady
        .then((qa) => startQaForCompletedRun(qa, qaEffects, run, store))
        .catch((error: unknown) => {
          console.warn('[qa] completed automation could not start QA:', error)
        })
  })
  const stop = () => service.stop()
  bindMiodStopAutomationScheduler(stop)
  // Stop before final profile flush so runs cannot persist afterward.
  registerCleanup(async () => {
    service.stop()
    qaSyncStopped = true
    if (qaSyncTimer) {
      clearTimeout(qaSyncTimer)
      qaSyncTimer = undefined
    }
    await qaReady.then(
      async (qa) => {
        await qa.stop()
        runtime.setQaService(null)
        if (runningQaService === qa) {
          runningQaService = null
        }
      },
      () => {}
    )
  })
  service.start()
}

function registerWaitingQaRuns(qa: QaService, effects: RuntimeQaEffects): void {
  for (const run of qa.engine.store.waiting()) {
    const project = run.rule.project
    if (run.ticket && project?.provider === 'github') {
      qa.registerRun({
        runId: run.id,
        owner: project.owner,
        repo: project.repo,
        issueNumber: run.ticket.number,
        marker: effects.marker(run)
      })
    }
  }
}

async function startQaForCompletedRun(
  qa: QaService,
  effects: RuntimeQaEffects,
  run: AutomationRun,
  store: AutomationStore
): Promise<void> {
  const automation = store.listAutomations().find((entry) => entry.id === run.automationId)
  const workspaceId = run.workspaceId ?? automation?.workspaceId
  if (!workspaceId) {
    return
  }
  const rule = qa.engine.store.rule(run.automationId, workspaceId, run.createdAt)
  if (!rule || rule.automatic === false || qa.engine.store.get(run.id)) {
    return
  }
  qa.engine.start({
    id: run.id,
    automationId: run.automationId,
    workspaceId,
    title: run.title,
    rule
  })
  await qa.engine.drain()
  const qaRun = qa.engine.store.get(run.id)
  const project = qaRun?.rule.project
  if (qaRun?.ticket && project?.provider === 'github') {
    qa.registerRun({
      runId: qaRun.id,
      owner: project.owner,
      repo: project.repo,
      issueNumber: qaRun.ticket.number,
      marker: effects.marker(qaRun)
    })
  }
}

/** Pending schedules/runs must keep the host alive. */
export function miodAutomationsKeepHostBusy(store: AutomationStore): boolean {
  return (
    store.listAutomations().some((automation) => automation.enabled) ||
    store.listAutomationRuns().some((run) => !isFinalAutomationRunStatus(run.status)) ||
    runningQaService?.engine.store.busy() === true
  )
}
