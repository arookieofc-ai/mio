import type {
  PreflightStatus,
  RefreshAgentsResult
} from '../../../../../shared/desktop-api/api/preflight/preflight-api'
import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import type {
  ComputerUsePermissionSetupResult,
  ComputerUsePermissionStatusResult
} from '../../../../../shared/computer/computer-use-permissions-types'
import type { SkillDiscoveryResult } from '../../../../../shared/skills/discovery/skills'
import type {
  SkillDeletePlan,
  SkillDeleteResult
} from '../../../../../shared/skills/deletion/skill-delete-contract'
import type {
  BundledSkillInstallResult,
  BundledSkillPlan
} from '../../../../../shared/skills/bundled/bundled-skill-plan'
import type {
  ManagedSkillInstall,
  SkillInstallResult
} from '../../../../../shared/skills/installation/skill-install-contract'
import { SKILL_DELETE_CAPABILITY } from '../../../../../shared/skills/capabilities/skill-install-capability'
import { callRuntimeResult, getRemoteRuntimeStatus } from '../../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'
import { isTauriNativeHost } from '../../tauri-native-host'
import { getBrowserPlatform } from '../web-storage'

export function createPreflightApi(): NonNullable<Partial<PreloadApi>['preflight']> {
  const fallbackStatus: PreflightStatus = {
    git: { installed: false },
    gh: { installed: false, authenticated: false },
    glab: { installed: false, authenticated: false },
    bitbucket: { configured: false, authenticated: false, account: null },
    azureDevOps: {
      configured: false,
      authenticated: false,
      account: null,
      baseUrl: null,
      tokenConfigured: false
    },
    gitea: {
      configured: false,
      authenticated: false,
      account: null,
      baseUrl: null,
      tokenConfigured: false
    }
  }
  const fallbackRefreshAgents: RefreshAgentsResult = {
    agents: [],
    addedPathSegments: [],
    shellHydrationOk: false,
    pathSource: 'sync_seed_only',
    pathFailureReason: 'spawn_error'
  }
  type WindowsTerminalCapabilityBridgeResult = {
    wslAvailable: boolean
    wslDistros: string[]
    pwshAvailable: boolean
    gitBashAvailable: boolean
    hostPlatform: NodeJS.Platform | null
  }
  const fallbackWindowsTerminalCapabilities = {
    wslAvailable: false,
    wslDistros: [],
    pwshAvailable: false,
    gitBashAvailable: false,
    hostPlatform: null
  }
  return {
    check: async (args) => {
      if (!requireActiveEnvironmentOrNull()) {
        return fallbackStatus
      }
      return callRuntimeResult<PreflightStatus>('preflight.check', args)
    },
    // The zcode probe spawns a host CLI; web must not decide the host’s install state.
    zcodeInteractiveCapability: async () => 'unknown' as const,
    detectAgents: async () => {
      if (!requireActiveEnvironmentOrNull()) {
        return []
      }
      return callRuntimeResult<string[]>('preflight.detectAgents').catch(() => [])
    },
    refreshAgents: (args) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult('preflight.refreshAgents', args)
            .then((result) => result as RefreshAgentsResult)
            .catch(() => fallbackRefreshAgents)
        : Promise.resolve(fallbackRefreshAgents),
    detectRemoteAgents: async (args) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<string[]>('preflight.detectRemoteAgents', args).catch(() => [])
        : [],
    detectRemoteWindowsTerminalCapabilities: async (args) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<WindowsTerminalCapabilityBridgeResult>(
            'preflight.detectRemoteWindowsTerminalCapabilities',
            args
          ).catch(() => fallbackWindowsTerminalCapabilities)
        : Promise.resolve(fallbackWindowsTerminalCapabilities)
  }
}

export function createDeveloperPermissionsApi(): NonNullable<
  Partial<PreloadApi>['developerPermissions']
> {
  return {
    getStatus: () => Promise.resolve([]),
    request: ({ id }) =>
      Promise.resolve({ id, status: 'unsupported', openedSystemSettings: false } as const),
    openSettings: () => Promise.resolve(),
    testLocalNetworkConnection: ({ host, port }) =>
      Promise.resolve({
        ok: false,
        host,
        port,
        testedAt: Date.now(),
        failure: 'unsupported'
      } as const)
  }
}

export function createComputerUsePermissionsApi(): NonNullable<
  Partial<PreloadApi>['computerUsePermissions']
> {
  return {
    getStatus: () =>
      callRuntimeResult<ComputerUsePermissionStatusResult>(
        'computer.permissionsStatus',
        {},
        15_000
      ),
    openSetup: (args) =>
      callRuntimeResult<ComputerUsePermissionSetupResult>(
        'computer.permissions',
        args ?? {},
        15_000
      ).catch((error: unknown) => {
        // Only a host without this method falls back; real failures (e.g. a cancelled Open) must surface.
        if (!(error instanceof Error && 'code' in error && error.code === 'method_not_found')) {
          throw error
        }
        return {
          platform: getBrowserPlatform(),
          helperAppPath: null,
          openedSettings: false,
          launchedHelper: false,
          nextStep: 'Computer-use permissions are managed on the Mio server.'
        }
      }),
    reset: () =>
      Promise.resolve({
        platform: getBrowserPlatform(),
        helperAppPath: null,
        helperUnavailableReason: 'web_client',
        bundleId: null,
        permissions: []
      })
  }
}

const SKILL_CLOUD_UNAVAILABLE_MESSAGE = 'Skill cloud sharing is not configured on this Mio host.'

export function createSkillsApi(): NonNullable<Partial<PreloadApi>['skills']> {
  return {
    discover: (target) =>
      callRuntimeResult<SkillDiscoveryResult>('skills.discover', target, 15_000),
    bundledPlan: (request) =>
      callRuntimeResult<BundledSkillPlan>('skills.planBundledMio', request ?? {}, 30_000),
    bundledExecute: (request) =>
      callRuntimeResult<BundledSkillInstallResult>('skills.executeBundledMio', request, 120_000),
    bundledAutoUpdate: (request) =>
      callRuntimeResult<BundledSkillInstallResult>('skills.autoUpdateBundledMio', request, 120_000),
    prepareShare: () => Promise.reject(new Error(SKILL_CLOUD_UNAVAILABLE_MESSAGE)),
    publishShare: () =>
      Promise.resolve({ status: 'unconfigured', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    cancelShare: () => Promise.resolve(),
    releaseShare: () => Promise.resolve(),
    resolveShare: () =>
      Promise.resolve({ status: 'unconfigured', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    installShare: () =>
      Promise.resolve({ status: 'unconfigured', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    installBundleShare: () =>
      Promise.resolve({ status: 'unconfigured', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    installPackageVersion: () =>
      Promise.resolve({ status: 'unconfigured', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    installBundlePackageVersion: () =>
      Promise.resolve({ status: 'unconfigured', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    cancelInstall: (input) =>
      callRuntimeResult<{ cancelled: boolean }>('skills.cancelInstall', {
        operationId: input.operationId
      }).catch(() => ({ cancelled: false })),
    previewInstall: () =>
      Promise.resolve({ status: 'unsupported', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    previewBundleInstall: () =>
      Promise.resolve({ status: 'unsupported', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    removeInstall: async (input) => {
      try {
        const value = await callRuntimeResult<SkillInstallResult>(
          'skills.removeInstall',
          {
            name: input.name,
            destination: input.destination,
            ...(input.conflictResolution ? { conflictResolution: input.conflictResolution } : {})
          },
          60_000
        )
        return { status: 'ok', value }
      } catch (error) {
        return {
          status: 'unsupported',
          message: error instanceof Error ? error.message : String(error)
        }
      }
    },
    deleteSupported: async () => {
      if (isTauriNativeHost()) {
        return true
      }
      const status = await getRemoteRuntimeStatus().catch(() => null)
      return status?.capabilities?.includes(SKILL_DELETE_CAPABILITY) === true
    },
    previewDelete: (request) =>
      callRuntimeResult<SkillDeletePlan>('skills.previewDelete', request, 60_000),
    delete: (request) => callRuntimeResult<SkillDeleteResult>('skills.delete', request, 5 * 60_000),
    listManagedInstalls: async () => {
      try {
        const value = await callRuntimeResult<ManagedSkillInstall[]>(
          'skills.listManagedInstalls',
          undefined,
          30_000
        )
        return { status: 'ok', value }
      } catch (error) {
        return {
          status: 'unsupported',
          message: error instanceof Error ? error.message : String(error)
        }
      }
    },
    getPackage: () =>
      Promise.resolve({ status: 'unconfigured', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    listOwnedShares: () =>
      Promise.resolve({ status: 'unconfigured', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    revokeShare: () =>
      Promise.resolve({ status: 'unconfigured', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    deletePackage: () =>
      Promise.resolve({ status: 'unconfigured', message: SKILL_CLOUD_UNAVAILABLE_MESSAGE }),
    listWslDistros: () =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<string[]>('host.wsl.listDistros').catch(() => [])
        : Promise.resolve([]),
    onInstallProgress: () => () => {},
    onShareProgress: () => () => {}
  }
}
