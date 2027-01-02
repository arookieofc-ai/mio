import type { TerminalExitCause } from '../../../../shared/terminal/pty/lifecycle/terminal-exit-cause'
import { shutdownRoutedDegradedSession } from './daemon-routed-session-shutdown'
import { terminateResolvedDaemonSession } from '../../server/daemon-fenced-termination'
import type { PtyFencedTerminationRequest } from '../../../../shared/terminal/pty/lifecycle/pty-fenced-termination'
import type { DaemonPtyAdapter } from '../adapter/daemon-pty-adapter'
import { combineUnsubscribes } from './combine-unsubscribes'
import { DegradedDaemonListeners } from './degraded-daemon-listeners'
import { shutdownDegradedFallbackSessions } from './degraded-daemon-fallback-shutdown'
import { inspectPtyProviderProcess } from '../../../providers/pty/process-inspection'
import type { IPtyProvider, PtySpawnOptions } from '../../../providers/pty/provider-contract'
import type { PtyBackgroundStreamEvent, PtyDataEvent } from '../../../providers/pty/events'
import type { PtyProcessInfo } from '../../../providers/pty/process-info'
import type { PtySpawnResult } from '../../../providers/pty/spawn-result'
import {
  adoptOwningProvider,
  attachDaemonOwnedSession,
  findDaemonAdapter,
  listProviderSessionIds
} from './degraded-daemon-session-routing'
import { DegradedDaemonFreshSpawnRouter } from './degraded-daemon-fresh-spawn-routing'
import { DegradedDaemonOwnerRecovery } from './degraded-daemon-owner-recovery'
import { RoutedDaemonPtyProviderBase } from './routed-daemon-pty-provider-base'

export class DegradedDaemonPtyProvider extends RoutedDaemonPtyProviderBase implements IPtyProvider {
  readonly isDegraded = true

  /** Runs terminals in this process, so they die with it. */
  readonly fallback: IPtyProvider
  private sessionProviders = new Map<string, IPtyProvider>()
  private freshSpawns: DegradedDaemonFreshSpawnRouter
  private ownerRecovery: DegradedDaemonOwnerRecovery
  private unsubscribers: (() => void)[] = []
  private readonly listeners = new DegradedDaemonListeners()

  constructor(opts: {
    current: DaemonPtyAdapter
    legacy: DaemonPtyAdapter[]
    fallback: IPtyProvider
    probeCurrentDaemonSpawn?: () => Promise<boolean>
  }) {
    super(opts.current, opts.legacy)
    this.fallback = opts.fallback
    this.freshSpawns = new DegradedDaemonFreshSpawnRouter(
      opts.current,
      opts.fallback,
      this.sessionProviders,
      opts.probeCurrentDaemonSpawn ?? null
    )
    this.ownerRecovery = new DegradedDaemonOwnerRecovery(
      this.allProviders(),
      this.allAdapters(),
      this.sessionProviders,
      (spawnOpts) => this.freshSpawns.spawn(spawnOpts)
    )

    for (const provider of this.allProviders()) {
      this.unsubscribers.push(
        provider.onData((payload) => this.listeners.emitData(payload)),
        provider.onExit((payload) => {
          this.ownerRecovery.forgetRoute(payload.id)
          this.listeners.emitExit(payload)
        })
      )
    }
    this.unsubscribers.push(...this.ownerRecovery.subscribeIdentityChanges())
  }

  async discoverDaemonSessions(): Promise<void> {
    await this.ownerRecovery.discoverRoutes()
  }

  get routesFreshSpawnsToLocalProvider(): true | undefined {
    return this.freshSpawns.routesToFallback
  }

  recoverFreshSpawnRouting = (): Promise<boolean> => this.freshSpawns.recover()

  supportsGitCredentialGuardHost = (id?: string): boolean =>
    this.freshSpawns.supportsGitGuardHost(id)

  canProvideAuthoritativeBufferSnapshot = (id: string): boolean =>
    this.freshSpawns.canProvideSnapshot(id)

  spawn = (opts: PtySpawnOptions): Promise<PtySpawnResult> => this.ownerRecovery.spawn(opts)

  attach = (id: string): ReturnType<IPtyProvider['attach']> =>
    attachDaemonOwnedSession(this.providerFor(id), this.fallback, id)

  hasPty(id: string): boolean {
    const mapped = this.sessionProviders.get(id)
    return mapped ? (mapped.hasPty?.(id) ?? true) : this.findProviderForExistingSession(id) !== null
  }

  async probePtyLiveness(id: string): Promise<boolean | null> {
    const mapped = this.sessionProviders.get(id)
    if (mapped && (mapped.hasPty?.(id) ?? true)) {
      return true
    }
    return await this.ownerRecovery.probe(id)
  }

  // Unknown IDs cannot borrow listing authority from the fresh-spawn provider.
  providesAgentSessionOwnerListings = (ptyId: string): boolean =>
    this.ownerRecovery.getVerifiedRoute(ptyId)?.providesAgentSessionOwnerListings?.(ptyId) === true

  supportsFencedTermination = (id: string): boolean =>
    this.ownerRecovery.getVerifiedRoute(id)?.supportsFencedTermination?.(id) === true

  killFenced = (request: PtyFencedTerminationRequest) =>
    terminateResolvedDaemonSession(request, () =>
      this.ownerRecovery.resolveFencedOwner(request.id, request.expectedIncarnationId)
    )

  shutdown = (id: string, opts: Parameters<IPtyProvider['shutdown']>[1]) =>
    shutdownRoutedDegradedSession(id, opts, this.providerFor(id), this.sessionProviders)

  // Foreground proof follows only an established route; other inspections keep their shipped unfenced shape.
  supportsForegroundObservation = (id: string) => this.ownerRecovery.observesForeground(id)
  inspectProcess(id: string, options?: Parameters<typeof inspectPtyProviderProcess>[2]) {
    const forwarded = options?.foregroundOnly === true ? options : undefined
    return this.hasPty(id)
      ? inspectPtyProviderProcess(this.providerFor(id), id, forwarded)
      : Promise.reject(new Error('terminal_gone'))
  }

  async listProcesses(
    opts?: Parameters<IPtyProvider['listProcesses']>[0]
  ): Promise<PtyProcessInfo[]> {
    return this.ownerRecovery.listProcesses(opts)
  }

  hasProvenWslPty(id: string, expectedIncarnationId?: string): boolean {
    return this.ownerRecovery.hasProvenWslPty(id, expectedIncarnationId)
  }

  onData = (callback: (payload: PtyDataEvent) => void): (() => void) =>
    this.listeners.onData(callback)

  onBackgroundStreamEvent(callback: (payload: PtyBackgroundStreamEvent) => void): () => void {
    return combineUnsubscribes(
      this.allProviders().flatMap((provider) => provider.onBackgroundStreamEvent?.(callback) ?? [])
    )
  }

  // Forward daemon endpoint failures so every affected pane can recover (STA-2373).
  onWriteUnavailable(callback: (payload: { id: string }) => void): () => void {
    return combineUnsubscribes(
      this.allAdapters().map((adapter) => adapter.onWriteUnavailable(callback))
    )
  }

  onReplay(callback: (payload: { id: string; data: string }) => void): () => void {
    const unsubscribes = this.allProviders().map((provider) => provider.onReplay(callback))
    let active = true
    const trackedUnsubscribe = (): void => {
      if (!active) {
        return
      }
      active = false
      const idx = this.unsubscribers.indexOf(trackedUnsubscribe)
      if (idx !== -1) {
        this.unsubscribers.splice(idx, 1)
      }
      combineUnsubscribes(unsubscribes)()
    }
    this.unsubscribers.push(trackedUnsubscribe)
    return trackedUnsubscribe
  }

  onExit = (callback: Parameters<IPtyProvider['onExit']>[0]): (() => void) =>
    this.listeners.onExit(callback)

  ackColdRestore(sessionId: string): void {
    findDaemonAdapter(this.sessionProviders, this.allAdapters(), sessionId)?.ackColdRestore(
      sessionId
    )
  }

  clearTombstone(sessionId: string): void {
    findDaemonAdapter(this.sessionProviders, this.allAdapters(), sessionId)?.clearTombstone(
      sessionId
    )
  }

  async reconcileOnStartup(validWorktreeIds: Set<string>): Promise<{
    alive: string[]
    killed: string[]
  }> {
    return await this.ownerRecovery.reconcileOnStartup(validWorktreeIds)
  }

  dispose(): void {
    this.disposeProviderOnly()
    for (const adapter of this.allAdapters()) {
      adapter.dispose()
    }
  }

  disposeProviderOnly(): void {
    combineUnsubscribes(this.unsubscribers.splice(0))()
  }

  async shutdownFallbackSessions(): Promise<number> {
    return shutdownDegradedFallbackSessions(this.sessionProviders, this.fallback)
  }

  getSessionIdsRoutedTo(route: 'current-daemon' | 'fallback'): string[] {
    const target = route === 'fallback' ? this.fallback : this.current
    return listProviderSessionIds(this.sessionProviders, target)
  }

  fanoutCurrentDaemonSyntheticExits(
    code: number,
    exit: { replacedByRestart?: true; cause?: TerminalExitCause } = {}
  ): void {
    for (const id of this.getSessionIdsRoutedTo('current-daemon')) {
      this.ownerRecovery.forgetRoute(id)
      // Restart also kills listed sessions the adapter never tracked as active.
      this.listeners.emitExit({ id, code, ...exit })
    }
  }

  async disconnectOnly(): Promise<void> {
    this.disposeProviderOnly()
    await Promise.all(this.allAdapters().map((adapter) => adapter.disconnectOnly()))
  }

  protected providerFor(sessionId: string): IPtyProvider {
    return (
      this.sessionProviders.get(sessionId) ??
      this.findProviderForExistingSession(sessionId) ??
      this.fallback
    )
  }

  protected defaultHostProvider(): IPtyProvider {
    return this.fallback
  }

  protected override colorQueryTargetProviders(): readonly IPtyProvider[] {
    return this.allProviders()
  }

  private findProviderForExistingSession(sessionId: string): IPtyProvider | null {
    return adoptOwningProvider(this.sessionProviders, this.allProviders(), sessionId)
  }

  private allProviders(): IPtyProvider[] {
    return [this.fallback, ...this.allAdapters()]
  }
}
