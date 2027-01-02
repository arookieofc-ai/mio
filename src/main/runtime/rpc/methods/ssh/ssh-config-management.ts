import {
  getSshTargetRegistryStore,
  getSshConnectionManager,
  listRegisteredSshTargets,
  SshTargetManagementUnservedError
} from '../../../../ssh/targets/ssh-target-registry'
import { listSshConfigHostsForPicker } from '../../../../ssh/config/ssh-config-host-listing'
import { resolveWithSshG } from '../../../../ssh/config/ssh-g-config-resolution'
import { workspaceMethod } from '../method-by-permission'
import { getPublicSshState } from '../../../hosts/platform-probe/public-ssh-state'
import {
  SshConfigHostList,
  SshConfigHostResolve,
  SshConfigImport,
  SshTarget
} from '../../../../../shared/rpc-contract/ssh/ssh-params'
import { toSshEditableTarget } from './ssh-editable-target'

// ssh.ts stays under the file-size lint cap; config sync and connection tests live here.
export const SSH_CONFIG_MANAGEMENT_METHODS = [
  workspaceMethod('ssh.importConfig', SshConfigImport, async (params) => {
    const store = getSshTargetRegistryStore()
    if (!store) {
      throw new SshTargetManagementUnservedError()
    }
    const result = await store.importFromSshConfig({ reAdopt: params.reAdopt === true })
    // Editable shape, never raw rows: config imports never carry secrets, but the wire keeps one boundary.
    return {
      targets: result.targets.map(toSshEditableTarget),
      repoReadoptions: result.repoReadoptions
    }
  }),
  workspaceMethod('ssh.listConfigHosts', SshConfigHostList, async (params) => {
    const store = getSshTargetRegistryStore()
    if (!store) {
      throw new SshTargetManagementUnservedError()
    }
    return listSshConfigHostsForPicker(store, {
      ...(params.query === undefined ? {} : { query: params.query }),
      ...(params.refresh === undefined ? {} : { refresh: params.refresh })
    })
  }),
  workspaceMethod('ssh.resolveConfigHost', SshConfigHostResolve, async (params) => {
    const store = getSshTargetRegistryStore()
    if (!store) {
      throw new SshTargetManagementUnservedError()
    }
    const resolved = await resolveWithSshG(params.alias)
    if (!resolved) {
      return { resolution: null }
    }
    return {
      resolution: {
        alias: params.alias,
        hostname: resolved.hostname,
        port: resolved.port,
        username: resolved.user ?? '',
        identityFiles: resolved.identityFile,
        ...(resolved.identityAgent === undefined ? {} : { identityAgent: resolved.identityAgent }),
        identitiesOnly: resolved.identitiesOnly,
        forwardAgent: resolved.forwardAgent,
        ...(resolved.gssapiAuthentication === undefined
          ? {}
          : { gssapiAuthentication: resolved.gssapiAuthentication }),
        ...(resolved.proxyCommand === undefined ? {} : { proxyCommand: resolved.proxyCommand }),
        proxyUseFdpass: resolved.proxyUseFdpass,
        ...(resolved.proxyJump === undefined ? {} : { jumpHost: resolved.proxyJump })
      }
    }
  }),
  workspaceMethod('ssh.testConnection', SshTarget, async (params) => {
    const manager = getSshConnectionManager()
    if (!manager) {
      throw new SshTargetManagementUnservedError()
    }
    const target = listRegisteredSshTargets().find((candidate) => candidate.id === params.targetId)
    if (!target) {
      throw new Error(`SSH target not found: ${params.targetId}`)
    }
    try {
      const conn = await manager.connect(target, { probe: true })
      // A passed test proves reachability, then closes; the sign-in is retained for the next real connect.
      await manager.disconnectConnection(target.id, conn, { quiet: true })
      return {
        success: true,
        state: getPublicSshState(manager.getState(target.id))
      }
    } catch (error) {
      // Connection tests surface the real reason; unlike ssh.connect, the user asked for a verdict.
      return {
        success: false,
        error: error instanceof Error ? error.message : 'SSH connection unavailable',
        state: getPublicSshState(manager.getState(target.id))
      }
    }
  })
]
