/**
 * The runtime-RPC face of the bridge: paired clients drive relay-era panes through these.
 * Served through the miod conversion seam; the registry itself answers empty/not-bridged.
 * COMPAT(legacy-relay-bridge): revisit 2027-01-15.
 */
import {
  SshLegacyRelayPane,
  SshLegacyRelayPaneDetach,
  SshLegacyRelayPaneOutputPaused,
  SshLegacyRelayPaneResize,
  SshLegacyRelayPaneWrite
} from '../../../../shared/rpc-contract/ssh/ssh-params'
import {
  attachLegacyRelayPane,
  closeLegacyRelayPane,
  detachLegacyRelayPane,
  isLegacyRelayBridgedPty,
  legacyRelayBridgedPanes,
  resizeLegacyRelayPane,
  setLegacyRelayOutputPaused,
  writeLegacyRelayPane
} from './legacy-relay-bridge-registry'
import { LegacyRelayReattachRepaint } from './legacy-relay-reattach-repaint'
import { defineMethod } from '../../../runtime/rpc/core'

// Viewers attach here, so each reattach asks the program to redraw over the raw replay tail.
const reattachRepaint = new LegacyRelayReattachRepaint(
  resizeLegacyRelayPane,
  isLegacyRelayBridgedPty
)

// Why host-admin: every channel reaches a remote shell, so paired clients need the same
// authority as ssh.connect; the registry itself answers empty/not-bridged when no bridge runs.
export const SSH_LEGACY_RELAY_BRIDGE_METHODS = [
  defineMethod({
    name: 'ssh.listLegacyRelayBridgedPanes',
    permission: 'host-admin',
    params: null,
    handler: () => ({ panes: legacyRelayBridgedPanes() })
  }),
  defineMethod({
    name: 'ssh.attachLegacyRelayBridgedPane',
    permission: 'host-admin',
    params: SshLegacyRelayPane,
    handler: async (params) => {
      const result = await attachLegacyRelayPane(params.ptyId)
      if (result.status === 'attached') {
        reattachRepaint.afterReattach(params.ptyId)
      } else if (result.status === 'exited') {
        reattachRepaint.forget(params.ptyId)
      }
      return result
    }
  }),
  defineMethod({
    name: 'ssh.detachLegacyRelayBridgedPane',
    permission: 'host-admin',
    params: SshLegacyRelayPaneDetach,
    handler: (params) => {
      if (params.acquisitionId !== undefined) {
        detachLegacyRelayPane(params.ptyId, params.acquisitionId)
      }
      return { detached: true }
    }
  }),
  defineMethod({
    name: 'ssh.closeLegacyRelayBridgedPane',
    permission: 'host-admin',
    params: SshLegacyRelayPane,
    handler: async (params) => {
      reattachRepaint.forget(params.ptyId)
      return closeLegacyRelayPane(params.ptyId)
    }
  }),
  defineMethod({
    name: 'ssh.writeLegacyRelayBridgedPane',
    permission: 'host-admin',
    params: SshLegacyRelayPaneWrite,
    handler: (params) => {
      writeLegacyRelayPane(params.ptyId, params.data)
      return { written: true }
    }
  }),
  defineMethod({
    name: 'ssh.resizeLegacyRelayBridgedPane',
    permission: 'host-admin',
    params: SshLegacyRelayPaneResize,
    handler: (params) => {
      resizeLegacyRelayPane(params.ptyId, params.cols, params.rows)
      reattachRepaint.noteResize(params.ptyId, params.cols, params.rows)
      return { resized: true }
    }
  }),
  defineMethod({
    name: 'ssh.setLegacyRelayBridgedPaneOutputPaused',
    permission: 'host-admin',
    params: SshLegacyRelayPaneOutputPaused,
    handler: (params) => {
      setLegacyRelayOutputPaused(params.ptyId, params.paused)
      return { paused: params.paused }
    }
  })
]
