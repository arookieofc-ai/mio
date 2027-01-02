import { lazyZodObject } from '../../../../../shared/schema/lazy-zod-schema'
import { workspaceCall } from '../method-by-permission'
import path from 'node:path'
import { z } from 'zod'
import {
  AttachParams,
  AxParams,
  ButtonParams,
  EmulatorAvailabilityParams,
  EmulatorListDevicesParams,
  EmulatorListSimulatorsParams,
  EmulatorUnregisterActiveParams,
  ExecParams,
  GestureParams,
  KillParams,
  LaunchParams,
  ListParams,
  LogcatParams,
  PermissionsParams,
  RotateParams,
  ShutdownParams,
  TapParams,
  TypeParams,
  WorktreeParam
} from '../../../../../shared/rpc-contract/emulator/emulator-params'

const InstallParams = lazyZodObject(() => ({
  path: z.string().refine((value) => path.isAbsolute(value), {
    message: 'path must be absolute'
  }),
  reinstall: z.boolean().optional(),
  device: z.string().optional(),
  emulator: z.string().optional(),
  worktree: z.string().optional()
}))

export const EMULATOR_METHODS = [
  workspaceCall('emulator.list', ListParams, 'emulatorList'),
  workspaceCall('emulator.attach', AttachParams, 'emulatorAttach'),
  workspaceCall('emulator.tap', TapParams, 'emulatorTap'),
  workspaceCall('emulator.gesture', GestureParams, 'emulatorGesture'),
  workspaceCall('emulator.type', TypeParams, 'emulatorType'),
  workspaceCall('emulator.button', ButtonParams, 'emulatorButton'),
  workspaceCall('emulator.checkInput', WorktreeParam, 'emulatorCheckInput'),
  workspaceCall('emulator.rotate', RotateParams, 'emulatorRotate'),
  workspaceCall('emulator.exec', ExecParams, 'emulatorExec'),
  workspaceCall('emulator.kill', KillParams, 'emulatorKill'),
  workspaceCall('emulator.shutdown', ShutdownParams, 'emulatorShutdown'),
  workspaceCall('emulator.listSimulators', EmulatorListSimulatorsParams, 'emulatorListSimulators'),
  workspaceCall('emulator.availability', EmulatorAvailabilityParams, 'emulatorAvailability'),
  workspaceCall('emulator.listDevices', EmulatorListDevicesParams, 'emulatorListDevices'),
  workspaceCall('emulator.install', InstallParams, 'emulatorInstall'),
  workspaceCall('emulator.launch', LaunchParams, 'emulatorLaunch'),
  workspaceCall('emulator.permissions', PermissionsParams, 'emulatorPermissions'),
  workspaceCall('emulator.ax', AxParams, 'emulatorAx'),
  workspaceCall('emulator.logcat', LogcatParams, 'emulatorLogcat'),
  workspaceCall(
    'emulator.unregisterActive',
    EmulatorUnregisterActiveParams,
    'emulatorUnregisterActive'
  )
]
