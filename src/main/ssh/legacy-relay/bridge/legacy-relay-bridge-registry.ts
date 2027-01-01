/**
 * Older clients still call these methods. This runtime has no relay host to serve their panes.
 * COMPAT(legacy-relay-bridge): revisit 2027-01-15.
 */
import type { EventProps } from '../../../../shared/telemetry/telemetry-event-classification'
import type {
  LegacyRelayBridgeAttachResult,
  LegacyRelayBridgeCloseResult,
  LegacyRelayBridgedPane
} from '../../../../shared/remote-runtime/relay/legacy-relay-bridge-contract'
import { parseAppSshPtyId } from '../../../../shared/remote-runtime/ssh/ssh-pty-id'
import type { SshPendingPtyKill } from '../../../../shared/remote-runtime/ssh/ssh-pending-pty-kill'
import type { SshRemotePtyLease } from '../../../../shared/remote-runtime/ssh/ssh-types'
import type { SshConnection } from '../../connection/ssh-connection'
import type { MioRuntimeService } from '../../../runtime/mio-runtime'
import type { PtyRetirementEvidence } from '../../../pty/process-retirement/pty-exit-proof'

type ReportPhase = EventProps<'ssh_host_server_legacy_relay_bridge'>['phase']

export type LegacyRelayBridgeHost = {
  leases: (targetId: string) => SshRemotePtyLease[]
  /** Ends the lease and any stop recorded on it: on the relay's proof, or on a stop it can't be sent. */
  retireLease: (targetId: string, relayPtyId: string, evidence: PtyRetirementEvidence) => void
  /** Persists a closed tab's stop on its lease, so a restart still sends it. */
  recordStop: (targetId: string, relayPtyId: string, pendingKill: SshPendingPtyKill) => void
  connection: (targetId: string) => SshConnection | null
  onPanesChanged: (panes: LegacyRelayBridgedPane[]) => void
  onData: (ptyId: string, data: string) => void
  onReplay: (ptyId: string, replay: string) => void
  onExit: (ptyId: string, code: number) => void
  report: (targetId: string, phase: ReportPhase, terminals: number) => void
  /** Absent: relay-era `mio` commands are refused, as before this host served them. */
  remoteCli?: {
    runtime: () => MioRuntimeService | null
    /** The per-host browser-control switch (DESKTOP_BROWSER_BRIDGE_SETTING_LABEL). */
    allowed: (targetId: string) => boolean
  }
}

type LegacyRelayStopProof = 'reported' | 'gone'

export function legacyRelayBridgedPanes(): LegacyRelayBridgedPane[] {
  return []
}

// Preserve the PTY parser's input checks for direct callers as well as RPC clients.
export async function attachLegacyRelayPane(
  ptyId: string,
  _replayInStream = false
): Promise<LegacyRelayBridgeAttachResult> {
  parseAppSshPtyId(ptyId)
  return { status: 'not-bridged' }
}

export function writeLegacyRelayPane(ptyId: string, _data: string): void {
  parseAppSshPtyId(ptyId)
}

export function resizeLegacyRelayPane(ptyId: string, _cols: number, _rows: number): void {
  parseAppSshPtyId(ptyId)
}

export function setLegacyRelayOutputPaused(_id: string, _paused: boolean, _replay = false): void {
  // This registry owns no output stream.
}

export function isLegacyRelayBridgedPty(ptyId: string): boolean {
  parseAppSshPtyId(ptyId)
  return false
}

export async function closeLegacyRelayPane(ptyId: string): Promise<LegacyRelayBridgeCloseResult> {
  parseAppSshPtyId(ptyId)
  return { status: 'not-bridged' }
}

export async function stopLegacyRelayPaneAndWait(
  ptyId: string,
  _deadlineMs: number
): Promise<LegacyRelayStopProof | null> {
  parseAppSshPtyId(ptyId)
  return null
}

export function detachLegacyRelayPane(ptyId: string, _acquisitionId: number): void {
  parseAppSshPtyId(ptyId)
}
