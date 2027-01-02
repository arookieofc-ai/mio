import type { TerminalOscColorQueryReplyColors } from '../../../../shared/terminal/protocol/queries/terminal-osc-color-reply'
import type { WriteSettlement } from '../../../../shared/terminal/pty/lifecycle/pty-write-settlement'
import type {
  IPtyProvider,
  PtyProviderBufferSnapshot,
  PtyProviderBufferSnapshotOptions
} from '../../../providers/pty/provider-contract'
import type { DaemonPtyAdapter } from '../adapter/daemon-pty-adapter'

export abstract class RoutedDaemonPtyProviderBase {
  protected current: DaemonPtyAdapter
  protected legacy: DaemonPtyAdapter[]

  constructor(current: DaemonPtyAdapter, legacy: DaemonPtyAdapter[]) {
    this.current = current
    this.legacy = legacy
  }

  protected abstract providerFor(sessionId: string): IPtyProvider
  protected abstract defaultHostProvider(): IPtyProvider

  protected colorQueryTargetProviders(): readonly IPtyProvider[] {
    return this.allAdapters()
  }

  protected allAdapters = (): DaemonPtyAdapter[] => [this.current, ...this.legacy]

  getPtyAvailability = (id: string): boolean | null =>
    this.providerFor(id).getPtyAvailability?.(id) ?? null

  write(id: string, data: string): boolean | void {
    return this.providerFor(id).write(id, data)
  }

  async writeWithSettlement(id: string, data: string): Promise<WriteSettlement> {
    return await this.providerFor(id).writeWithSettlement(id, data)
  }

  resize(id: string, cols: number, rows: number): void {
    this.providerFor(id).resize(id, cols, rows)
  }

  pauseProducer(id: string): void {
    this.providerFor(id).pauseProducer?.(id)
  }

  resumeProducer(id: string): void {
    this.providerFor(id).resumeProducer?.(id)
  }

  setPtyBackgrounded(id: string, background: boolean): void {
    this.providerFor(id).setPtyBackgrounded?.(id, background)
  }

  async sendSignal(id: string, signal: string): Promise<void> {
    await this.providerFor(id).sendSignal(id, signal)
  }

  async getCwd(id: string): Promise<string> {
    return this.providerFor(id).getCwd(id)
  }

  async getInitialCwd(id: string): Promise<string> {
    return this.providerFor(id).getInitialCwd(id)
  }

  async getAppliedSize(id: string): Promise<{ cols: number; rows: number } | null> {
    return (await this.providerFor(id).getAppliedSize?.(id)) ?? null
  }

  async getBufferSnapshot(
    id: string,
    opts?: PtyProviderBufferSnapshotOptions
  ): Promise<PtyProviderBufferSnapshot | null> {
    return (await this.providerFor(id).getBufferSnapshot?.(id, opts)) ?? null
  }

  async getImages(id: string, paintedSeq?: number) {
    return (await this.providerFor(id).getImages?.(id, paintedSeq)) ?? []
  }

  supportsVisibleProjectionSnapshot(id: string): boolean {
    return this.providerFor(id).supportsVisibleProjectionSnapshot?.(id) === true
  }

  clearBuffer = (id: string): Promise<void> => this.providerFor(id).clearBuffer(id)
  resetInputModes = (id: string): Promise<void> => this.providerFor(id).resetInputModes(id)

  async reportFocusLost(id: string): Promise<void> {
    await this.providerFor(id).reportFocusLost?.(id)
  }

  async requestRepaint(id: string): Promise<void> {
    await this.providerFor(id).requestRepaint?.(id)
  }

  async closeStartupQueryAuthority(id: string): Promise<number> {
    return (await this.providerFor(id).closeStartupQueryAuthority?.(id)) ?? 0
  }

  setColorQueryReplyColors(colors: TerminalOscColorQueryReplyColors): void {
    for (const provider of this.colorQueryTargetProviders()) {
      provider.setColorQueryReplyColors?.(colors)
    }
  }

  acknowledgeDataEvent(id: string, charCount: number): void {
    this.providerFor(id).acknowledgeDataEvent(id, charCount)
  }

  async hasChildProcesses(id: string): Promise<boolean> {
    return this.providerFor(id).hasChildProcesses(id)
  }

  async getForegroundProcess(id: string): Promise<string | null> {
    return this.providerFor(id).getForegroundProcess(id)
  }

  async confirmForegroundProcess(id: string): Promise<string | null> {
    return (await this.providerFor(id).confirmForegroundProcess?.(id)) ?? null
  }

  async confirmShellForeground(id: string): Promise<boolean> {
    return (await this.providerFor(id).confirmShellForeground?.(id)) ?? false
  }

  serialize = (ids: string[]): Promise<string> => this.defaultHostProvider().serialize(ids)

  async revive(state: string): Promise<void> {
    await this.defaultHostProvider().revive(state)
  }

  getDefaultShell = (): Promise<string> => this.defaultHostProvider().getDefaultShell()

  getProfiles = (): Promise<{ name: string; path: string }[]> =>
    this.defaultHostProvider().getProfiles()

  getCurrentAdapter(): DaemonPtyAdapter {
    return this.current
  }

  // Preserve array identity while removing exited legacy adapters in place.
  getLegacyAdapters(): readonly DaemonPtyAdapter[] {
    return this.legacy
  }

  getAllAdapters(): readonly DaemonPtyAdapter[] {
    return this.allAdapters()
  }
}
