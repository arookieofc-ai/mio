import {
  assertAgentSkillSharingAllowed,
  isAgentSkillSharingEnabled
} from '../../../../shared/skills/sharing/agent-skill-sharing-gate'
import { SharingUnavailableOnHostError } from '../../../../shared/remote-runtime/host-status/sharing-unavailable-on-host'
import type { SkillCloudService } from '../../../skills/cloud/skill-cloud-package-service'
import { assertTeamAllowsSkillSharing } from '../../../skills/cloud/skill-sharing-team-rule'
import type {
  RuntimeSkillCommandHost,
  RuntimeSkillCommandOwner
} from './runtime-skill-command-contract'
import type { RuntimeSkillCommands } from './runtime-skill-command-surface'

type LazySkillState = {
  readonly host: RuntimeSkillCommandHost
  skillCloudService: SkillCloudService | null
  loaded: RuntimeSkillCommands | null
  loadingPromise: Promise<RuntimeSkillCommands> | null
}

const lazyStates = new WeakMap<LazyRuntimeSkillCommands, LazySkillState>()

function getState(owner: LazyRuntimeSkillCommands): LazySkillState {
  const state = lazyStates.get(owner)
  if (!state) {
    throw new Error('LazyRuntimeSkillCommands state missing')
  }
  return state
}

function loadSkillCommands(owner: LazyRuntimeSkillCommands): Promise<RuntimeSkillCommands> {
  const state = getState(owner)
  if (state.loaded) {
    return Promise.resolve(state.loaded)
  }
  if (!state.loadingPromise) {
    state.loadingPromise = import('./runtime-skill-command-surface')
      .then(({ RuntimeSkillCommands: Ctor }) => {
        const instance = new Ctor(state.host)
        if (state.skillCloudService) {
          instance.setSkillCloudService(state.skillCloudService)
        }
        state.loaded = instance
        return instance
      })
      .catch((error: unknown) => {
        state.loadingPromise = null
        throw error
      })
  }
  return state.loadingPromise
}

export class LazyRuntimeSkillCommands implements RuntimeSkillCommandOwner {
  constructor(host: RuntimeSkillCommandHost) {
    lazyStates.set(this, {
      host,
      skillCloudService: null,
      loaded: null,
      loadingPromise: null
    })
  }

  setSkillCloudService(service: SkillCloudService): void {
    const state = getState(this)
    state.skillCloudService = service
    state.loaded?.setSkillCloudService(service)
  }

  hasSkillCloudService(): boolean {
    return getState(this).skillCloudService !== null
  }

  assertAgentSkillSharingAllowed(): void {
    const state = getState(this)
    if (!state.skillCloudService) {
      throw new SharingUnavailableOnHostError()
    }
    assertTeamAllowsSkillSharing()
    assertAgentSkillSharingAllowed(() => isAgentSkillSharingEnabled(state.host.getSettings()))
  }

  declare publishDiscoveredSkillsFromAgent: RuntimeSkillCommands['publishDiscoveredSkillsFromAgent']
  declare publishSkillPackage: RuntimeSkillCommands['publishSkillPackage']
  declare publishSkillPackageVersion: RuntimeSkillCommands['publishSkillPackageVersion']
  declare findOwnedSkillPackageId: RuntimeSkillCommands['findOwnedSkillPackageId']
  declare createSkillPackageShare: RuntimeSkillCommands['createSkillPackageShare']
  declare resolveSkillShare: RuntimeSkillCommands['resolveSkillShare']
  declare createSkillDownloadGrant: RuntimeSkillCommands['createSkillDownloadGrant']
  declare createSkillPackageVersionDownloadGrant: RuntimeSkillCommands['createSkillPackageVersionDownloadGrant']
  declare getSkillPackage: RuntimeSkillCommands['getSkillPackage']
  declare listOwnedSkillShares: RuntimeSkillCommands['listOwnedSkillShares']
  declare revokeSkillShare: RuntimeSkillCommands['revokeSkillShare']
  declare deleteSkillPackage: RuntimeSkillCommands['deleteSkillPackage']
  declare installSharedSkillRequest: RuntimeSkillCommands['installSharedSkillRequest']
  declare installSharedSkillBundleRequest: RuntimeSkillCommands['installSharedSkillBundleRequest']
  declare planLocalBundledSkills: RuntimeSkillCommands['planLocalBundledSkills']
  declare executeLocalBundledSkills: RuntimeSkillCommands['executeLocalBundledSkills']
  declare autoUpdateLocalBundledSkills: RuntimeSkillCommands['autoUpdateLocalBundledSkills']
  declare getSharedSkillInstallProgress: RuntimeSkillCommands['getSharedSkillInstallProgress']
  declare cancelSharedSkillInstall: RuntimeSkillCommands['cancelSharedSkillInstall']
  declare previewSharedSkillInstallRequest: RuntimeSkillCommands['previewSharedSkillInstallRequest']
  declare previewSharedSkillBundleInstallRequest: RuntimeSkillCommands['previewSharedSkillBundleInstallRequest']
  declare removeSharedSkillInstallRequest: RuntimeSkillCommands['removeSharedSkillInstallRequest']
  declare listManagedSkillInstalls: RuntimeSkillCommands['listManagedSkillInstalls']
  declare skillInstallDestinationUsesSsh: RuntimeSkillCommands['skillInstallDestinationUsesSsh']
  declare resolveSkillDiscoveryProviderRoots: RuntimeSkillCommands['resolveSkillDiscoveryProviderRoots']
  declare beginSkillUpload: RuntimeSkillCommands['beginSkillUpload']
  declare appendSkillUploadChunk: RuntimeSkillCommands['appendSkillUploadChunk']
  declare commitSkillUpload: RuntimeSkillCommands['commitSkillUpload']
  declare cancelSkillUpload: RuntimeSkillCommands['cancelSkillUpload']
  declare disposeSkillUploadSessions: RuntimeSkillCommands['disposeSkillUploadSessions']
}

type DeferredCommands = Omit<
  RuntimeSkillCommandOwner,
  'setSkillCloudService' | 'hasSkillCloudService' | 'assertAgentSkillSharingAllowed'
>

// The runtime binds these in prototype order. Progress, cancellation and disposal never start a load.
const methods = {
  publishDiscoveredSkillsFromAgent: 'load',
  publishSkillPackage: 'load',
  publishSkillPackageVersion: 'load',
  findOwnedSkillPackageId: 'load',
  createSkillPackageShare: 'load',
  resolveSkillShare: 'load',
  createSkillDownloadGrant: 'load',
  createSkillPackageVersionDownloadGrant: 'load',
  getSkillPackage: 'load',
  listOwnedSkillShares: 'load',
  revokeSkillShare: 'load',
  deleteSkillPackage: 'load',
  installSharedSkillRequest: 'load',
  installSharedSkillBundleRequest: 'load',
  planLocalBundledSkills: 'load',
  executeLocalBundledSkills: 'load',
  autoUpdateLocalBundledSkills: 'load',
  getSharedSkillInstallProgress(this: LazyRuntimeSkillCommands, operationId: string) {
    return getState(this).loaded?.getSharedSkillInstallProgress(operationId) ?? null
  },

  cancelSharedSkillInstall(this: LazyRuntimeSkillCommands, operationId: string) {
    return getState(this).loaded?.cancelSharedSkillInstall(operationId) ?? false
  },
  previewSharedSkillInstallRequest: 'load',
  previewSharedSkillBundleInstallRequest: 'load',
  removeSharedSkillInstallRequest: 'load',
  listManagedSkillInstalls: 'load',
  skillInstallDestinationUsesSsh: 'load',
  resolveSkillDiscoveryProviderRoots: 'load',
  beginSkillUpload: 'load',
  appendSkillUploadChunk: 'load',
  commitSkillUpload: 'load',
  cancelSkillUpload: 'load',
  async disposeSkillUploadSessions(this: LazyRuntimeSkillCommands): Promise<void> {
    const state = getState(this)
    if (state.loaded) {
      return state.loaded.disposeSkillUploadSessions()
    }
    if (state.loadingPromise) {
      const instance = await state.loadingPromise.catch(() => null)
      if (instance) {
        return instance.disposeSkillUploadSessions()
      }
    }
  }
} satisfies {
  [K in keyof DeferredCommands]:
    | DeferredCommands[K]
    | (ReturnType<DeferredCommands[K]> extends Promise<unknown> ? 'load' : never)
}

for (const [name, method] of Object.entries(methods)) {
  const delegate = {
    async [name](this: LazyRuntimeSkillCommands, ...args: never[]) {
      const owner: RuntimeSkillCommandOwner = await loadSkillCommands(this)
      const commands: Record<string, (...args: never[]) => unknown> = owner
      return commands[name](...args)
    }
  }
  Object.defineProperty(LazyRuntimeSkillCommands.prototype, name, {
    configurable: true,
    writable: true,
    value: method === 'load' ? delegate[name] : method
  })
}
