import type { RuntimeWorkspaceRepoScanRefresh } from './catalog/workspace-repo-scan-refresh'
import type {
  PortForwardEntry,
  SshConnectionState,
  UnrestoredPortForward
} from '../../../shared/remote-runtime/ssh/ssh-types'
import type { RuntimeHostStatusSnapshot } from '../../../shared/remote-runtime/host-status/runtime-host-status'
import { getPublicSshState } from '../hosts/platform-probe/public-ssh-state'
import { RuntimeBrowserHostBindings } from '../browser/installation/runtime-browser-host-bindings'

export abstract class MioRuntimeWithNotifySshStateChanged extends RuntimeBrowserHostBindings {
  protected abstract invalidateSshWorktreeScanCacheInternal(
    ...args: Parameters<RuntimeWorkspaceRepoScanRefresh['invalidateSshWorktreeScanCacheInternal']>
  ): ReturnType<RuntimeWorkspaceRepoScanRefresh['invalidateSshWorktreeScanCacheInternal']>

  // Main SSH handlers bypass runtime methods, so they need a client-event entrypoint.
  notifySshStateChanged(targetId: string, state: SshConnectionState): void {
    this.invalidateSshWorktreeScanCache(targetId)
    if (state.status !== 'connected') {
      this.legacyWorkerRecovery.cancelScope(`ssh:${targetId}`)
    }
    this.emitClientEvent({ type: 'sshStateChanged', targetId, state: getPublicSshState(state)! })
  }

  /** Interactive SSH auth prompt; the answer never enters events — ssh.submitCredential carries it. */
  notifySshCredentialRequest(request: {
    requestId: string
    targetId: string
    kind: 'passphrase' | 'password' | 'keyboard-interactive'
    detail: string
    echo?: boolean
  }): void {
    this.emitClientEvent({ type: 'sshCredentialRequest', ...request })
  }

  notifySshCredentialResolved(requestId: string): void {
    this.emitClientEvent({ type: 'sshCredentialResolved', requestId })
  }

  notifySshTargetRemoved(targetId: string): void {
    this.emitClientEvent({ type: 'sshTargetRemoved', targetId })
  }

  notifySshPortForwardsChanged(
    targetId: string,
    forwards: PortForwardEntry[],
    unrestored?: UnrestoredPortForward[]
  ): void {
    this.emitClientEvent({
      type: 'sshPortForwardsChanged',
      targetId,
      forwards,
      ...(unrestored ? { unrestored } : {})
    })
  }

  notifyRuntimeEnvironmentStatusChanged(snapshot: RuntimeHostStatusSnapshot): void {
    this.emitClientEvent({ type: 'runtimeEnvironmentStatusChanged', snapshot })
  }

  invalidateSshWorktreeScanCache(targetId: string): void {
    this.invalidateSshWorktreeScanCacheInternal(targetId)
  }
}
