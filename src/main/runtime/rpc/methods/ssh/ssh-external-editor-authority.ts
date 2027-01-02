import type { SshExternalEditorAuthorityResult } from '../../../../../shared/remote-runtime/ssh/ssh-types'
import { SshTarget } from '../../../../../shared/rpc-contract/ssh/ssh-params'
import { resolveVsCodeSshAuthority } from '../../../../ssh/external-editors/vscode-ssh-authority'
import {
  getSshTargetRegistryStore,
  listRegisteredSshTargets
} from '../../../../ssh/targets/ssh-target-registry'
import { workspaceMethod } from '../method-by-permission'

export const SSH_EXTERNAL_EDITOR_AUTHORITY_METHODS = [
  workspaceMethod(
    'ssh.resolveExternalEditorAuthority',
    SshTarget,
    (params): SshExternalEditorAuthorityResult => {
      if (!getSshTargetRegistryStore()) {
        return { ok: false, reason: 'remote-runtime-unsupported' }
      }
      const target = listRegisteredSshTargets().find(
        (candidate) => candidate.id === params.targetId
      )
      if (!target) {
        return { ok: false, reason: 'ssh-target-not-found' }
      }
      return resolveVsCodeSshAuthority(target)
    }
  )
]
