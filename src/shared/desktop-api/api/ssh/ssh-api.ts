import type { Merged, OnDesktopEvent } from '../../desktop-contracts'
import type {
  EnrichedDetectedPort,
  PortForwardEntry,
  SavedPortForward,
  UnrestoredPortForward,
  SshConfigHostListArgs,
  SshConfigHostListResult,
  SshConfigHostResolution,
  SshConfigImportResult,
  SshConnectionState,
  SshTarget,
  SshTargetAddResult,
  SshTargetCreateInput,
  SshTargetUpdateInput
} from '../../../remote-runtime/ssh/ssh-types'
import type { FilesystemPathFlavor } from '../../../file-access/filesystem-path-flavor'

type PortForwardArgs = Merged<{ targetId: string } & SavedPortForward>

export type SshApi = {
  listTargets: () => Promise<SshTarget[]>
  // Last known labels keyed by removed target ID, for workspaces still pinned to them.
  listRemovedTargetLabels: () => Promise<Record<string, string>>
  addTarget: (args: { target: SshTargetCreateInput }) => Promise<SshTargetAddResult>
  updateTarget: (args: { id: string; updates: SshTargetUpdateInput }) => Promise<SshTarget>
  removeTarget: (args: { id: string }) => Promise<void>
  importConfig: (args?: { reAdopt?: boolean }) => Promise<SshConfigImportResult>
  listConfigHosts: (args?: SshConfigHostListArgs) => Promise<SshConfigHostListResult>
  resolveConfigHost: (args: { alias: string }) => Promise<SshConfigHostResolution | null>
  /** `automatic`: a connect no user asked for; it never lifts a cancelled sign-in. */
  connect: (args: {
    targetId: string
    automatic?: boolean
    deployServer?: boolean
  }) => Promise<SshConnectionState | null>
  disconnect: (args: { targetId: string }) => Promise<void>
  getState: (args: { targetId: string }) => Promise<SshConnectionState | null>
  needsPassphrasePrompt: (args: { targetId: string }) => Promise<boolean>
  testConnection: (args: {
    targetId: string
  }) => Promise<{ success: boolean; error?: string; state?: SshConnectionState }>
  onStateChanged: OnDesktopEvent<{ targetId: string; state: SshConnectionState }>
  onTargetRemoved: OnDesktopEvent<{ targetId: string }>
  addPortForward: (args: PortForwardArgs) => Promise<PortForwardEntry>
  /** Desktop only: the forward of the host's localhost port, started on the same port here when free. */
  ensurePortForward?: (args: {
    targetId: string
    remotePort: number
  }) => Promise<{ entry: PortForwardEntry; created: boolean }>
  updatePortForward: (args: Merged<{ id: string } & PortForwardArgs>) => Promise<PortForwardEntry>
  removePortForward: (args: { id: string }) => Promise<PortForwardEntry | null>
  listPortForwards: (args?: { targetId?: string }) => Promise<PortForwardEntry[]>
  listUnrestoredPortForwards: (args: { targetId: string }) => Promise<UnrestoredPortForward[]>
  removeSavedPortForward: (args: Omit<PortForwardArgs, 'label'>) => Promise<void>
  listDetectedPorts: (args: { targetId: string }) => Promise<EnrichedDetectedPort[]>
  onPortForwardsChanged: OnDesktopEvent<{
    targetId: string
    forwards: PortForwardEntry[]
    unrestored?: UnrestoredPortForward[]
  }>
  onDetectedPortsChanged: OnDesktopEvent<{ targetId: string; ports: EnrichedDetectedPort[] }>
  browseDir: (args: { targetId: string; dirPath: string }) => Promise<{
    entries: { name: string; isDirectory: boolean }[]
    canCreateDirectory?: boolean
    resolvedPath: string
    pathFlavor: FilesystemPathFlavor
  }>
  onCredentialRequest: OnDesktopEvent<{
    requestId: string
    targetId: string
    kind: 'passphrase' | 'password' | 'keyboard-interactive'
    detail: string
    echo?: boolean
  }>
  onCredentialResolved: OnDesktopEvent<{ requestId: string }>
  submitCredential: (args: { requestId: string; value: string | null }) => Promise<void>
}
