import type { StructuredAgentSessionAtRestCommands } from '../options/structured-agent-session-at-rest-commands'
import type { AgentChatPermissionChoice } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import type { AgentSessionJournalIdentity } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { AgentSessionExecutionLocation } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { StructuredAgentSessionAdapter as Adapter } from './structured-agent-session-adapter'
import type { StructuredAgentSessionAcquisitionReceipt } from '../startup/structured-agent-session-startup-attempt-contract'
import type {
  StructuredAgentRegistration,
  StructuredAgentRegistry
} from './structured-agent-registry'

import {
  acquireSessionRoute,
  releaseSessionRoute,
  routeHasOwnedAcquisition,
  stoppedRouteAcquisition,
  stopSessionRoute,
  type SessionRoute
} from './structured-agent-session-acquisition-route'

const UNSUPPORTED_REWIND = { ok: false, reason: 'unsupported' } as const

export class StructuredAgentSessionAdapterRouter implements Adapter {
  private readonly routes = new Map<string, SessionRoute>()
  private allAdaptersClosed = false
  private closePromise: Promise<void> | null = null

  constructor(
    private readonly agents: StructuredAgentRegistry,
    private readonly closeAdapters: () => Promise<void>
  ) {}

  supportsCreate = (location: AgentSessionExecutionLocation, agent: string): boolean =>
    this.agents.registration(agent)?.adapter.supportsLocation?.(location) ?? false

  supportsLocation = (location: AgentSessionExecutionLocation): boolean =>
    this.adapters().some((adapter) => adapter.supportsLocation?.(location) ?? false)

  supportsTargetAccount = (agent: string): boolean =>
    this.agents.registration(agent)?.adapter.supportsTargetAccount?.(agent) ?? false

  /** Closure is permanent; late acquisition must never reopen routing to closed adapters. */
  async acquire(input: Parameters<Adapter['acquire']>[0]) {
    if (this.allAdaptersClosed) {
      throw new Error('structured session adapter router is closed')
    }
    return acquireSessionRoute(
      input,
      this.requireAgent(input.identity),
      this.routes,
      () => this.allAdaptersClosed
    )
  }

  releaseAcquisition = (input: { sessionId: string }): Promise<boolean> =>
    releaseSessionRoute(input, this.routes, () => this.adapters())

  open: Adapter['open'] = (input) => this.owner(input.sessionId).open(input)
  dispatch: Adapter['dispatch'] = (input) => this.owner(input.sessionId).dispatch(input)
  cancelTurn: Adapter['cancelTurn'] = (input) => this.owner(input.sessionId).cancelTurn(input)
  answerPrompt: Adapter['answerPrompt'] = (input) => this.owner(input.sessionId).answerPrompt(input)
  setOption: Adapter['setOption'] = (input) => this.owner(input.sessionId).setOption(input)
  dismissPrompt: NonNullable<Adapter['dismissPrompt']> = async (input) =>
    this.owner(input.sessionId).dismissPrompt?.(input)

  permissionModeRequiresAcquisition = (
    sessionId: string,
    mode: AgentChatPermissionChoice
  ): boolean | undefined =>
    this.live(sessionId)?.permissionModeRequiresAcquisition?.(sessionId, mode)

  launchAccountKey = (sessionId: string): string | null =>
    this.live(sessionId)?.launchAccountKey?.(sessionId) ?? null

  applyPermissionMode: NonNullable<Adapter['applyPermissionMode']> = async (input) => {
    await this.live(input.sessionId)?.applyPermissionMode?.(input)
  }

  permissionPickedWhileStarting: NonNullable<Adapter['permissionPickedWhileStarting']> = (input) =>
    this.live(input.sessionId)?.permissionPickedWhileStarting?.(input)

  runningPermissionMode: NonNullable<Adapter['runningPermissionMode']> = (sessionId) =>
    this.live(sessionId)?.runningPermissionMode?.(sessionId)

  settlePermissionTransition: NonNullable<Adapter['settlePermissionTransition']> = (input) =>
    this.live(input.sessionId)?.settlePermissionTransition?.(input) ?? Promise.resolve(true)

  /** Session support may narrow the owner’s declared rewind, never widen it. */
  rewindSupport: NonNullable<Adapter['rewindSupport']> = (sessionId, agent) => {
    const owner = this.capabilityOwner(sessionId, agent)
    return owner?.definition.capabilities.rewind
      ? (owner.adapter.rewindSupport?.(sessionId) ?? { supported: true })
      : { supported: false, reason: 'unsupported' }
  }

  prepareRewind: NonNullable<Adapter['prepareRewind']> = (input) =>
    this.owner(input.sessionId).prepareRewind?.(input) ?? Promise.resolve(UNSUPPORTED_REWIND)

  rewind: NonNullable<Adapter['rewind']> = (input) =>
    this.owner(input.sessionId).rewind?.(input) ?? Promise.resolve(UNSUPPORTED_REWIND)

  recoverRewind: NonNullable<Adapter['recoverRewind']> = (input) =>
    this.owner(input.sessionId).recoverRewind?.(input) ?? Promise.resolve(UNSUPPORTED_REWIND)

  forkForRewind: NonNullable<Adapter['forkForRewind']> = (input) =>
    this.recordAdapter(input.record)?.forkForRewind?.(input) ?? Promise.resolve(UNSUPPORTED_REWIND)

  /** Routed by the record's agent so a chat at rest still reaches its adapter. */
  nameProviderConversation: NonNullable<Adapter['nameProviderConversation']> = (input) =>
    this.recordAdapter(input.record)?.nameProviderConversation?.(input)

  renameProviderSession: NonNullable<Adapter['renameProviderSession']> = (input) =>
    this.recordAdapter(input.record)?.renameProviderSession?.(input) ?? Promise.resolve()

  stopProviderNaming = (): void => this.forEachAdapter((a) => a.stopProviderNaming?.())

  // Every adapter, so a session still starting hears it; only one that holds the session acts.
  promptSuggestionInterestChanged = (sessionId: string, wanted: boolean): void =>
    this.forEachAdapter((a) => a.promptSuggestionInterestChanged?.(sessionId, wanted))

  compact: NonNullable<Adapter['compact']> = (input) => {
    const compact = this.owner(input.sessionId).compact
    if (!compact) {
      throw new Error('Compaction is unavailable for this provider.')
    }
    return compact(input)
  }

  changeThreadGoal: NonNullable<Adapter['changeThreadGoal']> = (input) =>
    this.owner(input.sessionId).changeThreadGoal?.(input) ??
    Promise.resolve({ ok: false, rejected: 'Goals are unavailable for this provider.' })

  stopBackgroundTasks: NonNullable<Adapter['stopBackgroundTasks']> = (input) =>
    this.owner(input.sessionId).stopBackgroundTasks?.(input) ??
    Promise.resolve({ cancelled: false })

  backgroundTaskStops: NonNullable<Adapter['backgroundTaskStops']> = (id) =>
    this.live(id)?.backgroundTaskStops?.(id)

  holdsDispatch = (id: string): boolean => this.live(id)?.holdsDispatch?.(id) ?? false
  confirmIdle = (id: string) => this.live(id)?.confirmIdle?.(id)
  relayOpenWork = (id: string, rootTurnRunning: boolean) =>
    this.live(id)?.relayOpenWork?.(id, rootTurnRunning) ?? null
  liveTurnId = (id: string) => this.live(id)?.liveTurnId?.(id)
  keptLaunchOutgrown = (id: string, toolsOutdated: boolean, owesWork: () => Promise<boolean>) =>
    this.live(id)?.keptLaunchOutgrown?.(id, toolsOutdated, owesWork)
  requiresCliUpgradeRestart = (id: string, fence: number, owes: () => Promise<boolean>) =>
    this.live(id)?.requiresCliUpgradeRestart?.(id, fence, owes) ?? false
  steeringMode = (id: string) => this.live(id)?.steeringMode?.(id)
  requiresModelTransitionRestart: NonNullable<Adapter['requiresModelTransitionRestart']> = (
    input
  ) => this.live(input.sessionId)?.requiresModelTransitionRestart?.(input) ?? false
  capturePendingOutput: Adapter['capturePendingOutput'] = (input) =>
    this.live(input.sessionId)?.capturePendingOutput?.(input)
  heldSends = (id: string): ReadonlySet<string> | undefined => this.live(id)?.heldSends?.(id)
  holdsLiveProviderProcess = (id: string, acquisitionGeneration: string): boolean =>
    this.live(id)?.holdsLiveProviderProcess?.(id, acquisitionGeneration) ?? false

  // A start's owner outlives its route: exit acknowledgment may drop the route while the owner
  // still reads its ending, so both calls reach the adapters by exact generation, not by route.
  startupEnding = (sessionId: string, acquisitionGeneration: string) =>
    this.adapters()
      .map((adapter) => adapter.startupEnding?.(sessionId, acquisitionGeneration))
      .find((ending) => ending !== undefined)

  endedBeforeAcquire = (sessionId: string, generation: string): boolean =>
    this.adapters().some((each) => each.endedBeforeAcquire?.(sessionId, generation))

  retireStartup = (sessionId: string, acquisitionGeneration: string): void =>
    this.forEachAdapter((a) => a.retireStartup?.(sessionId, acquisitionGeneration))

  awaitStoppedRequestEnd = async (id: string, stoppedAt: number) =>
    this.live(id)?.awaitStoppedRequestEnd?.(id, stoppedAt)

  routePromptCancel: NonNullable<Adapter['routePromptCancel']> = (input) =>
    this.live(input.sessionId)?.routePromptCancel?.(input)

  readCommands: NonNullable<Adapter['readCommands']> = (id) => this.live(id)?.readCommands?.(id)

  atRestCommands: StructuredAgentSessionAtRestCommands = {
    read: (record) => this.atRestSource(record.provider)?.read(record),
    snapshot: (record) =>
      this.atRestSource(record.provider)?.snapshot?.(record) ?? { commandsPending: false },
    settled: async (record, budgetMs, independent) => {
      const source = this.atRestSource(record.provider)
      return source?.settled ? source.settled(record, budgetMs, independent) : source?.read(record)
    },
    onChange: (listener) => {
      const stops = this.adapters().flatMap((adapter) =>
        adapter.atRestCommands ? [adapter.atRestCommands.onChange(listener)] : []
      )
      return () => stops.forEach((stop) => stop())
    }
  }

  canSetOptionWhileIdle: Adapter['canSetOptionWhileIdle'] = (input) =>
    this.live(input.sessionId)?.canSetOptionWhileIdle?.(input) === true
  noteModelPick: Adapter['noteModelPick'] = (input) =>
    this.live(input.sessionId)?.noteModelPick?.(input)
  captureMessageSteeringInputs: Adapter['captureMessageSteeringInputs'] = (input) =>
    this.live(input.sessionId)?.captureMessageSteeringInputs?.(input) ?? {
      kind: 'codex-unavailable'
    }
  projectOptions: Adapter['projectOptions'] = (id, options) =>
    this.live(id)?.projectOptions?.(id, options)

  readOptions = (input: { sessionId: string; fence: number }) => {
    const reader = this.owner(input.sessionId).readOptions
    if (!reader) {
      throw new Error(`structured session ${input.sessionId} does not report options`)
    }
    return reader(input)
  }

  generateText: NonNullable<Adapter['generateText']> = (input) => {
    const { adapter } = this.requireAgent(input)
    return adapter.generateText
      ? adapter.generateText(input)
      : Promise.reject(new Error(`${input.agent} cannot run an independent text task`))
  }

  copyConversation: NonNullable<Adapter['copyConversation']> = (input) => {
    const { adapter } = this.requireAgent(input.identity)
    return adapter.copyConversation
      ? adapter.copyConversation(input)
      : Promise.reject(new Error(`${input.identity.agent} cannot copy a conversation`))
  }

  closeSession: NonNullable<Adapter['closeSession']> = (...args) =>
    this.stopSession(args[0], (adapter) => adapter.closeSession?.(...args))

  forceCloseSession = (sessionId: string): Promise<boolean> =>
    this.stopSession(sessionId, (adapter) =>
      (adapter.forceCloseSession ?? adapter.closeSession)?.call(adapter, sessionId)
    )

  disposeSession: NonNullable<Adapter['disposeSession']> = (...args) =>
    this.stopSession(args[0], (adapter) =>
      (adapter.disposeSession ?? adapter.closeSession)?.call(adapter, ...args)
    )

  private async stopSession(
    sessionId: string,
    stop: (adapter: Adapter) => Promise<boolean> | undefined
  ): Promise<boolean> {
    const route = this.routes.get(sessionId)
    if (!route) {
      // Missing routes prove no stop; claiming success would incorrectly release a durable lease.
      return false
    }
    return route.state === 'acquiring'
      ? this.releaseAcquisition({ sessionId })
      : stopSessionRoute(route, () => stop(route.registration.adapter))
  }

  hasOwnedAcquisition = (sessionId: string): boolean =>
    routeHasOwnedAcquisition(this.routes, sessionId)

  stoppedAcquisition = (sessionId: string): StructuredAgentSessionAcquisitionReceipt | undefined =>
    stoppedRouteAcquisition(this.routes, sessionId)

  async closeAll(): Promise<void> {
    if (this.allAdaptersClosed) {
      return
    }
    if (this.closePromise) {
      return this.closePromise
    }
    this.closePromise = (async () => {
      try {
        await this.closeAdapters()
        // Preserve per-session shutdown proof; an empty map cannot distinguish stopped from unseen sessions.
        for (const route of this.routes.values()) {
          route.state = 'stopped'
        }
        this.allAdaptersClosed = true
      } finally {
        this.closePromise = null
      }
    })()
    return this.closePromise
  }

  /** Retain stop receipts until durable ownership is released. */
  acknowledgeSessionRelease = (
    sessionId: string,
    acquisition?: StructuredAgentSessionAcquisitionReceipt
  ): void => {
    if (!acquisition || this.stoppedAcquisition(sessionId) === acquisition) {
      this.routes
        .get(sessionId)
        ?.registration.adapter.acknowledgeSessionRelease?.(sessionId, acquisition)
      this.routes.delete(sessionId)
    }
  }

  private owner(sessionId: string): Adapter {
    const adapter = this.live(sessionId)
    if (!adapter) {
      throw new Error(`no live structured adapter owns ${sessionId}`)
    }
    return adapter
  }

  private capabilityOwner(sessionId: string, agent?: string): StructuredAgentRegistration | null {
    const route = this.routes.get(sessionId)
    return route?.state === 'live'
      ? route.registration
      : agent
        ? this.agents.registration(agent)
        : null
  }

  private recordAdapter(record: { sessionId: string; provider: string }): Adapter | undefined {
    return this.capabilityOwner(record.sessionId, record.provider)?.adapter
  }

  private live(sessionId: string): Adapter | null {
    const route = this.routes.get(sessionId)
    return route?.state === 'live' ? route.registration.adapter : null
  }

  private atRestSource(provider: string): StructuredAgentSessionAtRestCommands | undefined {
    return this.agents.registration(provider)?.adapter.atRestCommands
  }

  private requireAgent(
    identity: Pick<AgentSessionJournalIdentity, 'agent'>
  ): StructuredAgentRegistration {
    const registration = this.agents.registration(identity.agent)
    if (!registration) {
      throw new Error(`structured sessions do not support ${identity.agent}`)
    }
    return registration
  }

  private adapters(): Adapter[] {
    return this.agents.registrations().map((registration) => registration.adapter)
  }

  private forEachAdapter(call: (adapter: Adapter) => void): void {
    this.adapters().forEach(call)
  }
}
