import path from 'node:path'
import {
  getRegisteredSshState,
  getSshConnectionManager,
  SshTargetManagementUnservedError
} from '../../../../ssh/targets/ssh-target-registry'
import { getSshConnectionGeneration } from '../../../../ssh/connection/authority/ssh-connection-generation'
import {
  getRemoteHostPlatform,
  type RemoteHostPlatform
} from '../../../../ssh/remote-host/ssh-remote-platform'
import type { SshRemotePlatform } from '../../../../../shared/remote-runtime/ssh/ssh-types'
import {
  SshDownloadFolder,
  SshReadFileChunk
} from '../../../../../shared/rpc-contract/ssh/ssh-params'
import { InvalidArgumentError } from '../../core'
import { workspaceMethod } from '../method-by-permission'

function remoteHostPlatformForOs(
  remotePlatform: SshRemotePlatform | undefined
): RemoteHostPlatform | undefined {
  if (!remotePlatform) {
    return undefined
  }
  return getRemoteHostPlatform(`${remotePlatform}-x64`)
}

function assertExpectedSshGeneration(
  targetId: string,
  expectedGeneration: number | undefined
): void {
  if (
    expectedGeneration !== undefined &&
    expectedGeneration !== getSshConnectionGeneration(targetId)
  ) {
    throw new Error('SSH connection changed; refresh and try again')
  }
}

export const SSH_FILE_TRANSFER_METHODS = [
  workspaceMethod('ssh.downloadFolder', SshDownloadFolder, async (params, { signal }) => {
    if (!path.isAbsolute(params.destinationPath)) {
      throw new InvalidArgumentError('Destination path must be absolute')
    }
    const manager = getSshConnectionManager()
    if (!manager) {
      throw new SshTargetManagementUnservedError()
    }
    const conn = manager.getConnection(params.targetId)
    if (!conn) {
      throw new Error(`SSH connection "${params.targetId}" not found`)
    }
    await conn.downloadFolder(params.dirPath, params.destinationPath, { signal })
    return { downloaded: true }
  }),
  workspaceMethod('ssh.readFileChunk', SshReadFileChunk, async (params) => {
    const manager = getSshConnectionManager()
    if (!manager) {
      throw new SshTargetManagementUnservedError()
    }
    assertExpectedSshGeneration(params.targetId, params.expectedGeneration)
    const conn = manager.getConnection(params.targetId)
    if (!conn) {
      throw new Error(`SSH connection "${params.targetId}" not found`)
    }
    const hostPlatform = remoteHostPlatformForOs(
      getRegisteredSshState(params.targetId)?.remotePlatform
    )
    const chunk = await conn.readFileChunk(
      params.filePath,
      params.offset,
      params.length,
      hostPlatform ? { hostPlatform } : undefined
    )
    assertExpectedSshGeneration(params.targetId, params.expectedGeneration)
    return chunk
  })
]
