import * as usageLimit from '../recovery/structured-agent-session-host-background'
import { createStructuredAgentSessionConversationReads } from './structured-agent-session-conversation-reads'
import { continuationContextReader as contextReader } from '../recovery/structured-agent-session-continuation-context'
import { structuredAgentStartJournal } from '../acquisition/structured-agent-start-journal'
import { StructuredConversationCommandController as CommandController } from '../operations/structured-conversation-command-controller'

import { createStartupRecovery } from '../recovery/structured-agent-session-restart-reconcile'
import { StructuredAgentSessionTaskQueue } from './structured-agent-session-task-queue'
import { StructuredAgentSessionHostRuntimeState } from './structured-agent-session-host-runtime-state'
import { structuredAgentSessionEntryDelegates } from '../acquisition/structured-agent-session-entry-delegates'
import { claimStructuredAgentSessionAgent as claimAgent } from '../startup/structured-agent-session-agent-start'
import {
  createStructuredAgentSessionHostMutationContext as createMutationContext,
  structuredAgentSessionMutationDelegates as createMutationDelegates
} from './structured-agent-session-host-mutation-wiring'
import * as lifetime from '../termination/structured-agent-session-conversation-lifetime'
import { createStructuredAgentSessionTabSurface as createTabs } from './structured-agent-session-host-tabs'
import { flushStructuredAgentSessionHost } from '../termination/structured-agent-session-host-teardown'
import type * as HostTypes from './structured-agent-session-host-types'
import { StructuredAgentSessionEventRecovery as EventRecovery } from '../termination/structured-agent-session-event-recovery'
import { StructuredAgentSessionBackgroundTaskChannel as Background } from '../publication/subscribers/structured-agent-session-background-task-channel'
import { StructuredAgentSessionClientDelivery } from '../publication/subscribers/structured-agent-session-client-delivery'
import { createStructuredAgentSessionPublicationWiring } from './structured-agent-session-publication-wiring'
import * as resume from '../recovery/structured-agent-session-restart-resume-host'
import { structuredAgentSessionRestartResumeSurfaces } from '../recovery/structured-agent-session-restart-resume-wiring'
import * as conversation from '../delivery/structured-agent-session-host-delivery'
import { wireStructuredAgentSessionQueuedMessages as wireQueuedMessages } from '../delivery/structured-agent-session-queued-wiring'
import * as sessionLogger from './structured-agent-session-logger'
import { createStructuredAgentSessionWorkspaceSleeper } from '../termination/structured-agent-session-workspace-sleep'
import { notifySessionLoopChildWorkChanged } from '../loops/structured-agent-session-loop-wiring'

export class StructuredAgentSessionHost {
  private readonly conversationCommands = new CommandController(() => this.mutationContext(), this)
  private readonly sessions = createStructuredAgentSessionPublicationWiring({
    client: () => this.clientDelivery,
    delivery: () => this.conversationDelivery,
    opened: (id) => usageLimit.opened(this.usageLimitContinue, this.queued, id),
    workChanged: (id) => this.runtimeState.refreshActivity(id),
    logger: () => this.deps.logger,
    now: () => this.now(),
    observeRows: () => this.deps.observeCommittedRows
  })
  private readonly queued = wireQueuedMessages(this.sessions, () => this.mutationContext())
  // Journal publication renews idle activity.
  private readonly clientDelivery = new StructuredAgentSessionClientDelivery(
    this.sessions,
    () => this.now(),
    () => this.deps,
    this.queued,
    (sessionId) => this.restartResume.onAgentStarted(sessionId),
    (sessionId) => {
      notifySessionLoopChildWorkChanged(this, sessionId)
      this.background.publish(sessionId)
    },
    (sessionId) => this.background.read(sessionId),
    (sessionId) => this.runtimeState?.startFlights.projectsStarting(sessionId) ?? false,
    this.sessions,
    (sessionId, cut) => usageLimit.published(this, sessionId, cut),
    (sessionId, readers) => this.runtimeState?.currentEventSink(sessionId)?.liveText(readers) ?? []
  )
  private readonly tasks = new StructuredAgentSessionTaskQueue()
  private readonly runtimeState: StructuredAgentSessionHostRuntimeState
  private readonly startup: ReturnType<typeof createStartupRecovery>
  readonly reconcileRestartLeases = () => this.startup.reconcileRestartLeases()
  private readonly lifetime: HostTypes.StructuredAgentSessionConversationLifetime
  private readonly conversationDelivery: conversation.StructuredAgentSessionConversationDelivery
  private readonly eventRecovery: EventRecovery
  private readonly background: Background
  readonly restartResume: ReturnType<typeof resume.createStructuredAgentSessionRestartResume>
  readonly usageLimitContinue: ReturnType<typeof usageLimit.start>

  private now = (): number => this.deps.now?.() ?? Date.now()

  constructor(readonly deps: HostTypes.StructuredAgentSessionHostDeps) {
    // Collaborators share a logger wrapper that cannot fail the operation it reports.
    this.deps = deps = sessionLogger.withNeverThrowingLogger(deps)
    this.clientDelivery.watchAtRestCommands(deps.adapter)
    this.background = new Background(
      deps,
      this.sessions,
      this.clientDelivery.subscribers,
      this.conversation,
      this.clientDelivery.readCurrentWork,
      this.clientDelivery.readChildWork,
      this.clientDelivery.childWorkIncomplete
    )
    this.runtimeState = new StructuredAgentSessionHostRuntimeState(
      deps,
      this.sessions,
      (id, e) => this.eventRecovery.recoverAfterSinkFailure(id, e),
      (expired) => this.lifetime.expireStartup(expired),
      (id) => this.conversationDelivery?.loop.isRunning(id) ?? false,
      this.clientDelivery
    )
    this.conversationDelivery = conversation.createStructuredAgentSessionConversationDelivery({
      deps,
      acquireAborts: this.runtimeState.acquireAborts,
      sessions: this.sessions,
      serialize: this.serialize,
      // Quit drains tracked starts before eviction so their children are stopped.
      trackStart: (start) => this.tasks.trackAttach(start),
      startProviderChild: (id, startedFor) => claimAgent(this.attachContext(), id, startedFor),
      deliveryOrder: this.runtimeState.deliveryOrder,
      startFlights: this.runtimeState.startFlights,
      readiness: (id, child) => this.runtimeState.startupAttempts.readiness(id, child),
      stopAgent: (id, ending) => this.lifetime.stopAgent(id, ending),
      clientDelivery: this.clientDelivery
    })
    this.startup = createStartupRecovery(deps, this.runtimeState.reconcileLeases, this.runtimeState)
    this.eventRecovery = new EventRecovery({
      deps,
      store: deps.store,
      sessions: this.sessions,
      flushLifecycle: (id) => this.runtimeState.lifecycleBarrier(id),
      publishStatus: this.clientDelivery.publishStatusAndSettlement,
      generationEnded: this.clientDelivery.publishGenerationEnded,
      serialize: (id, task) => this.tasks.trackAttach(this.serialize(id, task)),
      now: this.now,
      runtimeState: this.runtimeState,
      wakeDelivery: (id) => this.conversationDelivery.loop.wake(id),
      failStartingChild: (...args) => this.lifetime.failStartingChild(...args),
      trackOpen: (open) => this.tasks.trackAttach(open)
    })
    this.restartResume = resume.createStructuredAgentSessionRestartResume(deps, this.sessions, {
      ...structuredAgentSessionRestartResumeSurfaces(this, this.now),
      readChildWork: this.clientDelivery.readChildWork,
      childWorkOpen: this.clientDelivery.childWorkOpen,
      publishStatus: this.clientDelivery.publishStatusAndSettlement
    })
    this.lifetime = lifetime.createStructuredAgentSessionConversationLifetime({
      context: this.lifetimeContext,
      sessions: this.sessions,
      serialize: this.serialize,
      open: (id) => this.conversationDelivery.open(id),
      // In-flight starts count as execution before a child is indexed.
      deliveryActive: (id) => this.runtimeState.hasDeliveryWork(id),
      closeStatus: (id, options) => this.clientDelivery.closeSession(id, options),
      childWorkOpen: this.clientDelivery.childWorkOpen,
      viewed: this.reads.isViewed
    })
    this.continuationContext = contextReader(deps, this.lifetime.conversation)
    this.usageLimitContinue = usageLimit.start(this.mutationContext(), this, this.collaborators())
    this.runtimeState.startLeaseRenewal()
    this.lifetime.idleSweep.start()
  }

  hasSession = (sessionId: string): boolean => this.sessions.has(sessionId)
  loadedSessionIds = this.sessions.loadedSessionIds
  chatSessionCount = (): number => this.runtimeState.startFlights.countWith(this.loadedSessionIds())
  readonly reads = createStructuredAgentSessionConversationReads(() => ({
    ...this.lifetimeContext(),
    serialize: this.serialize,
    seal: (id) => this.runtimeState.sealEventSink(id),
    client: this.clientDelivery,
    conversation: this.conversation
  }))
  sessionAgent = this.reads.sessionAgent
  attentionReads = this.reads.attentionReads
  readModelCatalog = this.reads.readModelCatalog
  childAccountHome = this.reads.childAccountHome
  agentRunning = this.reads.agentRunning
  releaseOffAccount = (...a: [string, () => boolean]) => this.conversationDelivery.offAccount(...a)
  handleAdapterEvent = (e: Parameters<EventRecovery['handle']>[0]) => this.eventRecovery.handle(e)

  // Keep inference so publishStatus stays required in the attach-context spread.
  private lifetimeContext = () =>
    ({
      deps: this.deps,
      runtimeState: this.runtimeState,
      sessions: this.sessions,
      now: this.now,
      publishStatus: this.clientDelivery.publishStatus,
      generationEnded: this.clientDelivery.publishGenerationEnded,
      wakeDelivery: (id: string) => void this.conversationDelivery.loop.wake(id),
      endExitedChild: this.eventRecovery.endExitedChildUnderSerialize
    }) satisfies HostTypes.StructuredAgentSessionLifetimeContext

  private attachContext = (): HostTypes.StructuredAgentSessionAttachContext => ({
    ...this.lifetimeContext(),
    subscribers: this.clientDelivery.subscribers,
    tasks: this.tasks,
    reconcileLeases: this.runtimeState.reconcileLeases,
    serialize: this.serialize,
    openProviderChild: this.eventRecovery.openProviderChild,
    openConversation: this.conversationDelivery.open
  })

  /** Release resources; user-close cancels cut turns, while eviction leaves their failure reportable. */
  close: typeof this.lifetime.close = (...args) => this.lifetime.close(...args)

  /** Stop a finished background run's agent now, as the idle sweep would; owed work keeps it, and
   *  so does a viewer unless `anyway`. */
  releaseIdleSession = (id: string, anyway?: boolean) => this.lifetime.idleSweep.release(id, anyway)

  /** Stop hidden children too, using one bounded host snapshot. */
  sleepWorkspace = createStructuredAgentSessionWorkspaceSleeper(() => this.collaborators())

  serializeCreateIntent = this.tasks.serializeCreateIntent.bind(this.tasks)
  supportsCreate = this.reads.supportsCreate
  knownAgentIds = this.reads.knownAgentIds

  private readonly tabs = createTabs(this, this.sessions, this.clientDelivery, (ids) =>
    this.startup.recover(ids)
  )
  listSessionTabs = this.tabs.listSessionTabs
  isSessionTabVisible = this.tabs.isSessionTabVisible
  getPersistedVisibleSessionTabIndex = this.tabs.getPersistedVisibleSessionTabIndex
  getSessionTabId = this.tabs.getSessionTabId
  showSessionTabs = this.tabs.showSessionTabs
  setSessionTabVisibility = this.tabs.setSessionTabVisibility
  notifySessionTabHidden = this.tabs.notifySessionTabHidden
  seedSessionTabs = this.tabs.seedSessionTabs
  /** Includes unreadable chat records. */
  holdsSessions = this.reads.holdsSessions
  onSessionsHeld = this.reads.onSessionsHeld
  drainStatusWrites = this.clientDelivery.drainStatusWrites
  revealSession = this.reads.revealSession

  /** The chat's conversation lane: opens, attaches and creates hold it, so open-or-absent is exact. */
  serialize = this.tasks.serialize.bind(this.tasks)
  withForkSourceAdmission = this.serialize

  private readonly entry = structuredAgentSessionEntryDelegates(() => this.attachContext())
  attach = this.entry.attach
  create = this.entry.create

  /** Barrier for streamed event writes; `landed` waits for admitted writes only (relay acks). */
  flushStreamedEvents = (id: string, landed?: true) => this.runtimeState.flushEventSink(id, landed)

  /** Quit stops delivery and queued-card handover. */
  stopDelivery = () => {
    this.sessions.endPublications()
    for (const d of [this.conversationDelivery, this.queued.drain, this.usageLimitContinue]) {
      d.dispose()
    }
  }

  async flushAllStreamedEvents(options?: { trigger?: 'quit' | 'update' }): Promise<void> {
    this.stopDelivery()
    await flushStructuredAgentSessionHost({
      ...this.lifetimeContext(),
      ...this.collaborators(),
      idleSweep: this.lifetime,
      restartResume: this.restartResume,
      trigger: options?.trigger ?? 'quit'
    }).finally(() => this.clientDelivery.closeAll())
  }

  private mutationContext = () =>
    createMutationContext({
      ...this.collaborators(),
      queued: this.queued,
      attachContext: this.attachContext,
      trackProviderOperation: (op) => this.tasks.trackAttach(op),
      now: this.now
    })

  send = this.conversationCommands.send
  conversationCommand = this.conversationCommands.run
  readCommands = this.reads.readCommands

  queuedMessageSend = this.queued.queuedMessageSend
  queuedMessagesSendAll = this.queued.queuedMessagesSendAll
  queuedMessageDelete = this.queued.queuedMessageDelete
  queuedMessageMove = this.queued.queuedMessageMove
  queuedMessagesResume = this.queued.queuedMessagesResume
  queuedMessageUpdate = this.queued.queuedMessageUpdate
  queuedMessageEditHold = this.queued.queuedMessageEditHold
  wakeQueuedMessages = this.queued.refresh
  waitForSendSettlement = this.clientDelivery.waitForSendSettlement

  readonly mutations = createMutationDelegates(this.mutationContext, this.attachContext)
  cancel = this.mutations.cancel
  respondToPrompt = this.mutations.respondToPrompt
  approveAutoReviewDenial = this.mutations.approveAutoReviewDenial
  setOption = this.mutations.setOption
  changeThreadGoal = this.mutations.changeThreadGoal
  readOptions = this.mutations.readOptions
  rewind = this.mutations.rewind
  settleLateDispatch = this.mutations.settleLateDispatch

  readonly continuationContext: ReturnType<typeof contextReader>
  /** Opens the conversation at rest, starting no agent; Mio's own notes write through it. */
  conversation = (sessionId: string) => this.lifetime.conversation(sessionId)
  observeConversationPublications = this.sessions.observeConversationPublications
  handoffStatus = (sessionId: string) => this.background.handoffStatus(sessionId)
  history: Background['history'] = (...args) => this.background.history(...args)
  forkBoundary: Background['forkBoundary'] = (...a) => this.background.forkBoundary(...a)
  savedContent = (sessionId: string) => this.background.savedContent(sessionId)
  /** A conversation's bounded journal reads, opened at rest. */
  journalReads = async (id: string) => (await this.conversation(id)).journal.reads
  historyItem = (id: string, itemId: string) => this.background.historyItem(id, itemId)
  conversationOutline = (sessionId: string) => this.background.conversationOutline(sessionId)
  readCurrentRequests: Background['currentRequests'] = (req) => this.background.currentRequests(req)
  publishBackgroundTasks = (sessionId: string): void => this.background.publish(sessionId)

  namingPrompt = this.reads.namingPrompt
  approvalPrompt = this.reads.approvalPrompt
  automationRun = this.reads.automationRun
  queuedSendAnswer = this.reads.queuedSendAnswer
  sendAnswer = this.reads.sendAnswer
  mailObservation = this.reads.mailObservation
  holdMailSources = this.reads.holdMailSources
  currentWorkAtRest = this.reads.currentWorkAtRest
  regenerateConversationName = this.reads.regenerateConversationName
  setUserConversationName = this.reads.setUserConversationName
  skipAsyncQuestions = this.reads.skipAsyncQuestions

  private readonly startJournal = structuredAgentStartJournal(() => this.deps, this.conversation)
  captureAgentStartDestination = this.startJournal.captureAgentStartDestination
  appendAgentStart = this.startJournal.appendAgentStart

  currentWork = this.clientDelivery.readCurrentWork
  observeJournalPublications = this.clientDelivery.observeJournalPublications
  subscribe: Background['subscribe'] = (i) => this.reads.subscribe(i, this.background)
  publishWorkChanged: (sessionId: string) => void = this.clientDelivery.publishGenerationEnded
  publishChildWorkEvidence = this.clientDelivery.publishChildWork
  hasOpenSubagents = (id: string) => this.clientDelivery.childWorkOpen(id, 'agent')
  unsubscribe = (id: string, key: string): void => this.clientDelivery.subscribers.close(id, key)
  subscribeStatus = this.clientDelivery.subscribeStatus
  publishConversationName = this.clientDelivery.publishConversationName
  subscribeTurnCompletions = this.clientDelivery.subscribeTurnCompletions
  readStatusSummary = this.clientDelivery.readStatusSummary
  publishedWork = this.clientDelivery.readPublishedWork
  /** The usage-limit continue as the journal stands now, ahead of the next status publish. */
  readUsageLimitContinue = async (id: string) =>
    this.usageLimitContinue.readState(id, await this.clientDelivery.readUsageLimitCut(id))

  private collaborators = () => ({
    deps: this.deps,
    tasks: this.tasks,
    lifetime: this.lifetime,
    sessions: this.sessions,
    conversationDelivery: this.conversationDelivery,
    runtimeState: this.runtimeState,
    clientDelivery: this.clientDelivery,
    subscribers: this.clientDelivery.subscribers,
    serialize: this.serialize
  })
  collaboratorsForTests = this.collaborators
}
