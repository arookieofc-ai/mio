import type { AgentTransitionDetector } from '../../../agent-hooks/observations/agent-transition-detector'
import {
  readCrewRuntimeInputs,
  watchCrewRuntimeSources
} from '../../orchestration/crew/crew-runtime-watch'
import { CrewReadModel } from '../../orchestration/crew/crew-read-model'
import { getPublishedHostDescriptor } from '../../hosts/platform-probe/host-descriptor'
import { existsSync } from 'node:fs'
import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { CrewChanges } from '../../orchestration/crew/crew-changes'
import { MioRuntimeWithWebhookOperations } from './webhook-operations'
import { subscribeWorkerApprovals } from '../../orchestration/crew/worker-approval-stream'
import { readCrewApprovals } from '../../orchestration/crew/crew-query'
import {
  formatMioSessionAddress,
  isMioSessionId,
  parseMioSessionAddress
} from '../../../../shared/agent-session/identity/mio-session-address'
import type { OrchestrationWorkerApprovalsFrame } from '../../../../shared/orchestration/orchestration-crew'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  workerDockSourceOfSession,
  workerDockSourceSessions
} from '../../orchestration/dock/worker-dock-source'

export abstract class MioRuntimeWithCrewOperations extends MioRuntimeWithWebhookOperations {
  abstract readonly agentTransitions: Pick<AgentTransitionDetector, 'subscribe'>

  private unwatchCrewDb: (() => void) | undefined
  // Not a field initializer: a base constructor can bind the database before this class's fields run.
  declare private orchestrationDbChangesSlot: CrewChanges | undefined
  /** The orchestration database's own changes (Runs, Dispatches, mail), without terminal identity's. */
  private get orchestrationDbChanges(): CrewChanges {
    return (this.orchestrationDbChangesSlot ??= new CrewChanges())
  }

  protected bindCrewChanges(db: OrchestrationDb): void {
    this.unwatchCrewDb?.()
    let closed = false
    let queued = false
    const publishSources = () => {
      if (closed || queued || !db.workerDockSources.hasChanges) {
        return
      }
      queued = true
      queueMicrotask(() => {
        queued = false
        if (closed) {
          return
        }
        try {
          if (db.db.isTransaction) {
            return
          }
          const host = getStructuredAgentSessionHost()
          for (const source of db.workerDockSources.changedSources()) {
            if (closed) {
              return
            }
            let sessions: string[]
            try {
              // A cleared chat shows a later session of the source's lineage.
              sessions = workerDockSourceSessions(source)
            } catch (error) {
              console.warn('[orchestration] resolving worker dock source sessions failed', error)
              sessions = [source]
            }
            for (const sessionId of sessions) {
              if (closed) {
                return
              }
              try {
                host?.publishBackgroundTasks(sessionId)
              } catch (error) {
                console.warn('[orchestration] publishing background tasks failed', error)
              }
            }
          }
        } catch (error) {
          console.warn('[orchestration] publishing worker dock sources failed', error)
        }
      })
    }
    const unwatchSources = db.workerDockSources.watch(publishSources)
    const unwatchDb = db.crewChanges.subscribe((facets) => {
      if (closed) {
        return
      }
      publishSources()
      this.orchestrationDbChanges.notify(facets)
      this.crewChanges.notify(facets)
    })
    let unwatchClose: (() => void) | undefined
    const teardown = () => {
      if (closed) {
        return
      }
      closed = true
      unwatchClose?.()
      unwatchSources()
      unwatchDb()
    }
    unwatchClose = db.onClose(teardown)
    this.unwatchCrewDb = teardown
    this.orchestrationDbChanges.notify()
    this.crewChanges.notify()
    publishSources()
  }

  private readonly crewReadModel = new CrewReadModel(
    (previous) =>
      readCrewRuntimeInputs(
        this.crewRuntimeReaders(),
        this._orchestrationDb,
        // Read only while no database is bound: a status wake must not stat the disk.
        !this._orchestrationDb && existsSync(this.orchestrationDbPath()),
        getPublishedHostDescriptor(this.runtimeId)?.installationId ?? this.runtimeId,
        previous
      ),
    (wake, relevance, idle) =>
      watchCrewRuntimeSources(
        {
          store: this.store,
          watchChanges: this.crewChanges.subscribeWithIdle,
          watchTransitions: (listener) => this.agentTransitions.subscribe(listener),
          watchClient: (listener) => this.onClientEvent(listener)
        },
        wake,
        relevance,
        idle
      )
  )

  getOrchestrationCrewSnapshot(party: string) {
    return this.crewReadModel.read(party)
  }

  /** Wakes for changes `party`'s rows can show. */
  watchOrchestrationCrew = (party: string) => (wake: () => void) =>
    this.crewReadModel.subscribe(wake, party)

  /** A chat coordinator's worker approvals: its own mailbox and its Runs', read only on their changes. */
  subscribeOrchestrationWorkerApprovals(
    party: string,
    emit: (frame: OrchestrationWorkerApprovalsFrame) => void
  ): () => void {
    const parsed = parseMioSessionAddress(party)
    return subscribeWorkerApprovals(
      {
        mailboxes: () => {
          const db = this._orchestrationDb
          // Workers address a cleared chat (a bot's Home Chat) at its /clear root.
          const mioSessionId = parsed && workerDockSourceOfSession(parsed)
          return db && mioSessionId && isMioSessionId(mioSessionId)
            ? [
                ...new Set([party, formatMioSessionAddress(mioSessionId)]),
                ...db
                  .runsBoundToCoordinator({ mioSessionId, paneKey: null, terminalHandle: null })
                  .map((run) => `run:${run.id}`)
              ]
            : []
        },
        approvals: (mailboxes) => {
          const db = this._orchestrationDb
          return db ? readCrewApprovals(db, mailboxes) : []
        },
        workers: () => this.crewReadModel.read(party).sections.managing,
        // Terminal identity notices (every agent status or title change) say nothing about approvals.
        watch: this.orchestrationDbChanges.subscribe
      },
      emit
    )
  }
}
