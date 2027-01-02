import type { ZodType } from 'zod'
import {
  callComputerSidecarAction,
  callComputerSidecarCapabilities,
  callComputerSidecarLaunchApp,
  callComputerSidecarListApps,
  callComputerSidecarListWindows,
  callComputerSidecarSnapshot
} from '../../../../computer/sidecar-transport/sidecar-client'
import { assertTeamAllowsComputerUse } from '../../../../computer/computer-team-policy'
import { desktopControlMethod, workspaceMethod } from '../method-by-permission'
import {
  Click,
  ComputerObserveTarget,
  ComputerPermissions,
  Drag,
  Hotkey,
  LaunchApp,
  ListApps,
  ListWindows,
  PasteText,
  PerformSecondaryAction,
  PressKey,
  Scroll,
  SetValue,
  TypeText
} from '../../../../../shared/rpc-contract/computer/computer-schemas-params'
import {
  ComputerCapabilitiesParams,
  ComputerPermissionsStatusParams
} from '../../../../../shared/rpc-contract/computer/computer-params'

type SidecarAction = Parameters<typeof callComputerSidecarAction>[0]

function computerAction<Action extends SidecarAction, Schema extends ZodType>(
  action: Action,
  schema: Schema
) {
  return desktopControlMethod(`computer.${action}` as const, schema, async (params) => {
    return await callComputerSidecarAction(action, params)
  })
}

export const COMPUTER_METHODS = [
  workspaceMethod('computer.capabilities', ComputerCapabilitiesParams, async () => {
    return await callComputerSidecarCapabilities()
  }),
  desktopControlMethod('computer.listApps', ListApps, async () => {
    return await callComputerSidecarListApps()
  }),
  desktopControlMethod('computer.permissions', ComputerPermissions, async (params) => {
    assertTeamAllowsComputerUse()
    const { openComputerUsePermissions } =
      await import('../../../../computer/macos-permissions/macos-computer-use-permissions')
    return openComputerUsePermissions(params.id, { skipGranted: params.skipGranted === true })
  }),
  workspaceMethod('computer.permissionsStatus', ComputerPermissionsStatusParams, async () => {
    const { computerUsePermissionStatusGate } =
      await import('../../../../computer/macos-permissions/macos-computer-use-permission-status-gate')
    return computerUsePermissionStatusGate.read()
  }),
  desktopControlMethod('computer.launchApp', LaunchApp, async (params) => {
    return await callComputerSidecarLaunchApp(params)
  }),
  desktopControlMethod('computer.listWindows', ListWindows, async (params) => {
    return await callComputerSidecarListWindows(params)
  }),
  desktopControlMethod('computer.getAppState', ComputerObserveTarget, async (params) => {
    return await callComputerSidecarSnapshot(params)
  }),
  computerAction('click', Click),
  computerAction('performSecondaryAction', PerformSecondaryAction),
  computerAction('scroll', Scroll),
  computerAction('drag', Drag),
  computerAction('typeText', TypeText),
  computerAction('pressKey', PressKey),
  computerAction('hotkey', Hotkey),
  computerAction('pasteText', PasteText),
  computerAction('setValue', SetValue)
]
