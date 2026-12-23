import { readFile } from 'node:fs/promises'
import {
  getWslHostDeploymentStorePath,
  parseWslHostDeploymentsText
} from '../../../shared/remote-runtime/host-store/wsl-host-deployment-store'
import { scanWslMoveCutovers } from '../../persistence/moving-wsl-projects/cutover-recovery/wsl-move-cutover-journal'
import {
  isWslMoveFenceReadable,
  loadWslMoveFence
} from '../../persistence/moving-wsl-projects/quiescence/wsl-move-scope-guard'
import { resolveWslHostLaunchGate, wslHostsGateOpen } from './wsl-host-gate'

async function hasSavedDeployment(userDataPath: string): Promise<boolean> {
  const path = getWslHostDeploymentStorePath(userDataPath)
  try {
    const data = parseWslHostDeploymentsText(path, await readFile(path, 'utf8'))
    return (
      !!data.fileUnreadable || data.deployments.length > 0 || data.unreadableEnvironmentIds.size > 0
    )
  } catch (error) {
    return !(error instanceof Error && 'code' in error && error.code === 'ENOENT')
  }
}

export async function loadWslHostLaunchState(userDataPath: string): Promise<void> {
  loadWslMoveFence(userDataPath)
  const hasWslMoveCutover =
    !isWslMoveFenceReadable() || scanWslMoveCutovers(userDataPath).length > 0
  resolveWslHostLaunchGate({
    hasWslMoveCutover,
    hasSavedWslHost: !wslHostsGateOpen() && (await hasSavedDeployment(userDataPath))
  })
}
