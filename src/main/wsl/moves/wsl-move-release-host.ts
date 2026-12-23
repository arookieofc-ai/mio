import { z } from 'zod'
import { errorMessage } from '../../../shared/errors/error-message'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { hostScopeCensusIsComplete } from '../../../shared/execution-host/runtime-listing-host-scope'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { executionHostIdSchema } from '../../../shared/workspace-session/workspace-session-tab-schemas'
import type { WslMoveCutover } from '../../../shared/wsl-move/wsl-move-cutover'
import type { WslMoveRewriteScope } from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-rewrite-scope'
import { wslHostKeptForPeers } from '../host-lifecycle/wsl-host-kept-for-peers'
import { isWslDistroRegistered } from '../discovery/wsl-distro-registry-id'
import { getWslHostService } from '../host-lifecycle/wsl-host-service-instance'
import { defaultWslMiodEnvironmentId } from '../miod/wsl-miod-environment-id'
import type { HostRequest } from './wsl-move-destination'
import { connectWslMoveHost } from './wsl-move-host'
import { wslMoveHostRunsStopped } from './wsl-move-release-automations'

const terminalList = lazyZodSchema(() =>
  z.object({
    terminals: z.array(z.object({ worktreeId: z.string().min(1) })),
    totalCount: z.number().int().nonnegative(),
    truncated: z.boolean(),
    hostScope: z
      .object({
        hostIds: z.array(executionHostIdSchema),
        omittedHostIds: z.array(executionHostIdSchema)
      })
      .optional()
  })
)

export class WslMoveHostUnavailableError extends Error {
  constructor(
    readonly detail: string,
    cause?: unknown
  ) {
    super(cause === undefined ? detail : `${detail}: ${errorMessage(cause)}`)
    this.name = 'WslMoveHostUnavailableError'
  }
}

type ReleaseHost = {
  distroGuid?: string
  environmentId: string
  readHolding: () => Promise<{
    repoIds: readonly string[]
    folderWorkspaceIds: readonly string[]
  }>
  request: HostRequest
}

type ReleaseHostInventory = {
  state: 'missing-service' | 'no-record' | 'pending-removal' | 'present'
}

export type WslMoveReleaseHostPorts = {
  isDistroRegistered: (distro: string, distroGuid?: string) => Promise<boolean | null>
  connectHost: (
    userDataPath: string,
    distro: string,
    mode: 'user' | 'automatic'
  ) => Promise<ReleaseHost | null>
  readHostInventory: (environmentId: string) => Promise<ReleaseHostInventory>
  hostKeptForPeers: (userDataPath: string, environmentId: string) => Promise<boolean> | boolean
}

async function readReleaseHostInventory(environmentId: string): Promise<ReleaseHostInventory> {
  const service = getWslHostService()
  if (!service) {
    return { state: 'missing-service' }
  }
  const record = await service.recordForEnvironment(environmentId)
  if (!record) {
    return { state: 'no-record' }
  }
  return { state: record.pendingStop ? 'pending-removal' : 'present' }
}

export const defaultHostPorts: WslMoveReleaseHostPorts = {
  isDistroRegistered: isWslDistroRegistered,
  connectHost: connectWslMoveHost,
  readHostInventory: readReleaseHostInventory,
  hostKeptForPeers: wslHostKeptForPeers
}

function hostErrorDetail(error: unknown, fallback: string): string {
  const message = errorMessage(error)
  return message.startsWith('wsl_move_') ? message : fallback
}

function asHostUnavailable(error: unknown, fallback: string): WslMoveHostUnavailableError {
  return error instanceof WslMoveHostUnavailableError
    ? error
    : new WslMoveHostUnavailableError(hostErrorDetail(error, fallback), error)
}

async function hostEvidence<T>(read: () => Promise<T>, fallback: string): Promise<T> {
  try {
    return await read()
  } catch (error) {
    throw asHostUnavailable(error, fallback)
  }
}

async function hostTerminalsStopped(request: HostRequest, scope: WslMoveRewriteScope) {
  const { terminals, totalCount, truncated, hostScope } = terminalList.parse(
    await request('terminal.list', {
      requireFreshPtyLiveness: true,
      includePreview: false,
      includeVisualLayouts: false,
      limit: 10000
    })
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the schema proves the shape; the census validates host-id legibility itself.
  if (
    truncated ||
    totalCount !== terminals.length ||
    !hostScope?.hostIds.includes(LOCAL_EXECUTION_HOST_ID) ||
    !hostScopeCensusIsComplete(hostScope)
  ) {
    throw new Error('wsl_move_terminal_list_incomplete')
  }
  return terminals.every((row) => !scope.inScope(row.worktreeId))
}

export async function releaseHost(
  userDataPath: string,
  move: Readonly<WslMoveCutover>,
  ports: WslMoveReleaseHostPorts
): Promise<HostRequest | null> {
  const { distro, distroGuid } = move.manifest.source
  const registered = await ports.isDistroRegistered(distro, distroGuid)
  if (registered === false) {
    return null
  }
  if (!registered || !distroGuid) {
    throw new Error('wsl_move_distro_identity_unverified')
  }
  const environmentId = defaultWslMiodEnvironmentId(distro)
  if (move.destinationEnvironmentId !== environmentId) {
    throw new Error('wsl_move_host_identity_unverified')
  }
  const inventory = await ports.readHostInventory(environmentId)
  if (inventory.state === 'pending-removal') {
    throw new Error('host-removal-pending')
  }
  if (inventory.state === 'no-record') {
    if (await ports.hostKeptForPeers(userDataPath, environmentId)) {
      throw new Error('host-kept-for-peers')
    }
    return null
  }
  if (inventory.state === 'missing-service') {
    throw new Error('wsl_move_host_service_unavailable')
  }
  let host: ReleaseHost | null
  try {
    host = await ports.connectHost(userDataPath, distro, 'automatic')
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'wsl_move_distro_identity_unverified' ||
        error.message === 'wsl_move_host_identity_unverified')
    ) {
      throw error
    }
    throw asHostUnavailable(error, 'wsl_move_host_connect_failed')
  }
  if (!host) {
    throw new WslMoveHostUnavailableError('wsl_move_host_connect_failed')
  }
  if (host.distroGuid !== distroGuid || host.environmentId !== move.destinationEnvironmentId) {
    throw new Error('wsl_move_host_identity_unverified')
  }
  const holding = await hostEvidence(() => host.readHolding(), 'wsl_move_host_holding_unreadable')
  const { scopeRepoIds: repoIds, scopeFolderWorkspaceIds: folderWorkspaceIds } =
    move.manifest.source
  if (
    !repoIds.every((id) => holding.repoIds.includes(id)) ||
    !folderWorkspaceIds.every((id) => holding.folderWorkspaceIds.includes(id))
  ) {
    throw new Error('wsl_move_host_holding_changed')
  }
  return host.request
}

export async function wslMoveHostActivityStopped(
  request: HostRequest | null,
  ids: readonly string[],
  scope: WslMoveRewriteScope
): Promise<boolean> {
  if (!request) {
    return true
  }
  const stopped = await hostEvidence(
    () => wslMoveHostRunsStopped(request, ids),
    'wsl_move_automation_activity_unverifiable'
  )
  return (
    stopped &&
    hostEvidence(
      () => hostTerminalsStopped(request, scope),
      'wsl_move_terminal_activity_unverifiable'
    )
  )
}
