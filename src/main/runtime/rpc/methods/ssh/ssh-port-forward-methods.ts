import { workspaceMethod } from '../method-by-permission'
import { getRegisteredSshPortForwardHandlers } from '../../../../ssh/port-forwarding/ssh-port-forward-registry'
import {
  SshAddPortForward,
  SshEnsurePortForward,
  SshListPortForwards,
  SshRemovePortForward,
  SshRemoveSavedPortForward,
  SshTarget,
  SshUpdatePortForward
} from '../../../../../shared/rpc-contract/ssh/ssh-params'

export const SSH_PORT_FORWARD_METHODS = [
  workspaceMethod('ssh.addPortForward', SshAddPortForward, (params) =>
    getRegisteredSshPortForwardHandlers().addPortForward(params)
  ),
  workspaceMethod('ssh.ensurePortForward', SshEnsurePortForward, (params) =>
    getRegisteredSshPortForwardHandlers().ensurePortForward(params)
  ),
  workspaceMethod('ssh.updatePortForward', SshUpdatePortForward, (params) =>
    getRegisteredSshPortForwardHandlers().updatePortForward(params)
  ),
  workspaceMethod('ssh.removePortForward', SshRemovePortForward, (params) =>
    getRegisteredSshPortForwardHandlers().removePortForward(params)
  ),
  workspaceMethod('ssh.listPortForwards', SshListPortForwards, (params) =>
    getRegisteredSshPortForwardHandlers().listPortForwards(params)
  ),
  workspaceMethod('ssh.listUnrestoredPortForwards', SshTarget, (params) =>
    getRegisteredSshPortForwardHandlers().listUnrestoredPortForwards({
      targetId: params.targetId
    })
  ),
  workspaceMethod('ssh.removeSavedPortForward', SshRemoveSavedPortForward, async (params) => {
    await getRegisteredSshPortForwardHandlers().removeSavedPortForward(params)
    return { removed: true }
  }),
  workspaceMethod('ssh.listDetectedPorts', SshTarget, (params) =>
    getRegisteredSshPortForwardHandlers().listDetectedPorts({ targetId: params.targetId })
  )
]
