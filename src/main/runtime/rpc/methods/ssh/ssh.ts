import {
  connectRegisteredSshTarget,
  disconnectRegisteredSshTarget,
  getRegisteredSshState,
  getRegisteredSshTargetMutations,
  getSshConnectionManager,
  listRegisteredRemovedSshTargetLabels,
  listRegisteredSshTargets,
  SshTargetManagementUnservedError
} from '../../../../ssh/targets/ssh-target-registry'
import { createSshDirectory } from '../../../../ssh/filesystem/ssh-create-directory'
import { browseSshDirectory } from '../../../../ssh/filesystem/ssh-remote-directory-browse'
import { submitSshRuntimeCredential } from '../../../../ssh/ssh-runtime-credential-bridge'
import { hostAdminMethod, workspaceMethod } from '../method-by-permission'
import {
  getPublicSshError,
  getPublicSshState
} from '../../../hosts/platform-probe/public-ssh-state'
import type { SshTargetSummary } from '../../../../../shared/remote-runtime/ssh/ssh-types'
import {
  SshBrowseDir,
  SshCreateDir,
  SshConnect,
  SshCredentialSubmit,
  SshTarget,
  SshTargetAdd,
  SshTargetUpdate
} from '../../../../../shared/rpc-contract/ssh/ssh-params'
import { SSH_LEGACY_RELAY_BRIDGE_METHODS } from '../../../../ipc/pty/runtime/kill'
import { SSH_NEEDS_PASSPHRASE_METHODS } from '../ssh-needs-passphrase'
import { SSH_CONFIG_MANAGEMENT_METHODS } from './ssh-config-management'
import { SSH_EXTERNAL_EDITOR_AUTHORITY_METHODS } from './ssh-external-editor-authority'
import { SSH_FILE_TRANSFER_METHODS } from './ssh-file-transfer-methods'
import { SSH_PORT_FORWARD_METHODS } from './ssh-port-forward-methods'
import {
  pickSshEditableFields,
  toSshEditableTarget,
  toSshTargetSummary,
  withExplicitRemoteCliControl
} from './ssh-editable-target'

function listRegisteredSshTargetSummaries(): SshTargetSummary[] {
  return listRegisteredSshTargets().map(toSshTargetSummary)
}

export const SSH_METHODS = [
  workspaceMethod('ssh.getState', SshTarget, (params) => ({
    state: getPublicSshState(getRegisteredSshState(params.targetId) ?? null)
  })),
  hostAdminMethod('ssh.connect', SshConnect, async (params) => {
    try {
      const state = await connectRegisteredSshTarget(params.targetId, {
        automatic: params.automatic === true,
        deployServer: params.deployServer === true && !params.automatic
      })
      return { state: getPublicSshState(state) }
    } catch {
      const state = getRegisteredSshState(params.targetId)
      throw new Error(getPublicSshError(state?.status ?? 'error'))
    }
  }),
  hostAdminMethod('ssh.disconnect', SshTarget, async (params) => {
    await disconnectRegisteredSshTarget(params.targetId)
    return { disconnected: true }
  }),
  // Legacy direct calls must preserve the HUB-private secret boundary too.
  workspaceMethod('ssh.listTargets', null, () => ({ targets: listRegisteredSshTargetSummaries() })),
  // Expose only display identity; SSH addresses, jump chains and credentials stay HUB-private.
  workspaceMethod('ssh.listTargetSummaries', null, () => ({
    targets: listRegisteredSshTargetSummaries()
  })),
  workspaceMethod('ssh.listRemovedTargetLabels', null, () => ({
    labels: listRegisteredRemovedSshTargetLabels()
  })),
  // Workspace callers can already edit this host's SSH config via terminals; target management grants equivalent power.
  workspaceMethod('ssh.listEditableTargets', null, () => ({
    targets: listRegisteredSshTargets().map(toSshEditableTarget)
  })),
  workspaceMethod('ssh.addTarget', SshTargetAdd, (params) => {
    const result = getRegisteredSshTargetMutations().add({
      ...withExplicitRemoteCliControl(params.target),
      source: 'manual'
    })
    return {
      target: toSshEditableTarget(result.target),
      repoReadoptions: result.repoReadoptions
    }
  }),
  workspaceMethod('ssh.updateTarget', SshTargetUpdate, (params) => {
    // Replace semantics clear omitted optional fields, matching SSH settings.
    const updated = getRegisteredSshTargetMutations().update(params.targetId, {
      ...pickSshEditableFields(withExplicitRemoteCliControl(params.target)),
      source: 'manual'
    })
    if (!updated) {
      throw new Error(`SSH target not found: ${params.targetId}`)
    }
    return { target: toSshEditableTarget(updated) }
  }),
  workspaceMethod('ssh.removeTarget', SshTarget, async (params, { runtime }) => {
    await getRegisteredSshTargetMutations().remove(params.targetId)
    // Paired clients mirror removal locally; the desktop window hears it through its own IPC.
    runtime.notifySshTargetRemoved(params.targetId)
    return { removed: true }
  }),
  // Relay-era panes an older Mio still runs stay drivable for paired clients.
  ...SSH_LEGACY_RELAY_BRIDGE_METHODS,
  workspaceMethod('ssh.browseDir', SshBrowseDir, async (params) => {
    const manager = getSshConnectionManager()
    if (!manager) {
      throw new SshTargetManagementUnservedError()
    }
    const listing = await browseSshDirectory(manager, params.targetId, params.dirPath)
    return { ...listing, canCreateDirectory: true }
  }),
  workspaceMethod('ssh.createDir', SshCreateDir, (params) =>
    createSshDirectory(getSshConnectionManager(), params)
  ),
  // Config sync and connection tests live in their own module; ssh.ts stays under the lint cap.
  ...SSH_CONFIG_MANAGEMENT_METHODS,
  workspaceMethod('ssh.submitCredential', SshCredentialSubmit, (params) => {
    // A settled or expired id answers false; the client then drops its stale copy of the prompt.
    return { accepted: submitSshRuntimeCredential(params.requestId, params.value) }
  }),
  // Desktop answers over IPC; paired clients ask the runtime instead.
  ...SSH_NEEDS_PASSPHRASE_METHODS,
  ...SSH_PORT_FORWARD_METHODS,
  ...SSH_FILE_TRANSFER_METHODS,
  ...SSH_EXTERNAL_EDITOR_AUTHORITY_METHODS
]
