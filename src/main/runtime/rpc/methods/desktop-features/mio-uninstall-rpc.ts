import { access, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { hostAdminMethod, workspaceMethod } from '../method-by-permission'
import { getAppEnvironment } from '../../../../../shared/app-lifecycle/app-environment'
import {
  getDaemonProvider,
  disconnectDaemon
} from '../../../../daemon/providers/lifecycle/daemon-provider-state'
import { getCliInstallStatus, removeCli } from '../../../../cli/cli-registration-service'
import type {
  MioUninstallInstallKind,
  MioUninstallPlan
} from '../../../../../shared/uninstall/mio-uninstall-types'
import { MioUninstallRunStepParams } from '../../../../../shared/rpc-contract/desktop-features/desktop-feature-params'

function detectInstallKind(): MioUninstallInstallKind {
  if (process.platform === 'darwin') {
    return 'mac-app'
  }
  if (process.platform === 'win32') {
    return 'windows-installer'
  }
  if (process.env.APPIMAGE) {
    return 'linux-appimage'
  }
  return 'unknown'
}

async function pathExists(target: string): Promise<boolean> {
  return access(target).then(
    () => true,
    () => false
  )
}

async function buildUninstallPlan(): Promise<MioUninstallPlan> {
  const userDataPath = getAppEnvironment().getPath('userData')
  const cliStatus = await getCliInstallStatus().catch(() => null)
  const hookScriptsDir = join(userDataPath, 'hooks')
  const hasHookScripts = await pathExists(hookScriptsDir)
  const daemon = getDaemonProvider()

  return {
    installKind: detectInstallKind(),
    agents: [],
    cliCommand:
      cliStatus && (cliStatus.state === 'installed' || cliStatus.state === 'stale')
        ? {
            commandName: cliStatus.commandName,
            location: cliStatus.commandPath ?? cliStatus.commandName,
            state: 'present',
            detail: null
          }
        : null,
    backgroundService: null,
    hookScripts: hasHookScripts
      ? {
          location: hookScriptsDir,
          state: 'present',
          detail: null
        }
      : null,
    hosts: [],
    terminalDaemon: daemon
      ? {
          location: 'Mio terminal daemon',
          state: 'present',
          detail: null
        }
      : null,
    otherMioBuildName: null,
    appPath: process.execPath || null,
    removeAppCommand: null
  }
}

export const MIO_UNINSTALL_RPC_METHODS = [
  workspaceMethod('mioUninstall.getPlan', null, async (): Promise<MioUninstallPlan> =>
    buildUninstallPlan()
  ),
  hostAdminMethod(
    'mioUninstall.runStep',
    MioUninstallRunStepParams,
    async (params): Promise<MioUninstallPlan> => {
      const plan = await buildUninstallPlan()
      if (params.step === 'cli-command' && plan.cliCommand) {
        try {
          await removeCli()
          plan.cliCommand = { ...plan.cliCommand, state: 'removed', detail: null }
        } catch (error) {
          plan.cliCommand = {
            ...plan.cliCommand,
            state: 'error',
            detail: error instanceof Error ? error.message : String(error)
          }
        }
      } else if (params.step === 'hook-scripts' && plan.hookScripts) {
        try {
          await rm(plan.hookScripts.location, { recursive: true, force: true })
          plan.hookScripts = { ...plan.hookScripts, state: 'removed', detail: null }
        } catch (error) {
          plan.hookScripts = {
            ...plan.hookScripts,
            state: 'error',
            detail: error instanceof Error ? error.message : String(error)
          }
        }
      } else if (params.step === 'terminal-daemon' && plan.terminalDaemon) {
        try {
          await disconnectDaemon()
          plan.terminalDaemon = { ...plan.terminalDaemon, state: 'removed', detail: null }
        } catch (error) {
          plan.terminalDaemon = {
            ...plan.terminalDaemon,
            state: 'error',
            detail: error instanceof Error ? error.message : String(error)
          }
        }
      }
      return plan
    }
  )
]
