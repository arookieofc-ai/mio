import { skillsAdminMethod, workspaceMethod } from '../method-by-permission'
import type { z } from 'zod'
import { getAppEnvironment } from '../../../../../shared/app-lifecycle/app-environment'
import { SkillDeleteRequestSchema } from '../../../../../shared/skills/deletion/skill-delete-contract'
import {
  BundledSkillAutoUpdateRequestSchema,
  BundledSkillExecuteRequestSchema,
  BundledSkillPlanRequestSchema
} from '../../../../../shared/skills/bundled/bundled-skill-plan'
import {
  previewSkillDeleteRequest,
  runSkillDeleteRequest,
  type SkillDeleteRequestDependencies
} from '../../../../skills/skill-delete/skill-delete-request'
import type { SkillDiscoveryTargetSchema } from '../../../../../shared/skills/discovery/skills'
import {
  SkillInstallPreviewRequestSchema,
  SkillInstallRequestSchema,
  SkillRemoveRequestSchema
} from '../../../../../shared/skills/installation/skill-install-contract'
import {
  SkillBundleInstallProgressSchema,
  SkillBundleInstallRequestSchema
} from '../../../../../shared/skills/installation/skill-bundle-install-contract'
import {
  SkillUploadBeginRequestSchema,
  SkillUploadChunkRequestSchema,
  SkillUploadCommitRequestSchema
} from '../../../../../shared/skills/sharing/skill-upload-session-contract'
import {
  discoverSkillsOnTarget,
  resolveSkillDiscoveryTarget,
  type ResolvedSkillDiscoveryTarget
} from '../../../../skills/discovery/skill-discovery-target'
import { SKILL_INSTALL_RESULT_V2_CAPABILITY } from '../../../../../shared/skills/capabilities/skill-install-capability'
import type { MioRuntimeService } from '../../../mio-runtime'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import {
  AGENT_SKILL_SHARING_UNSUPPORTED_ENVIRONMENT_CODE,
  AgentSkillShareRequestSchema,
  AgentSkillSharingError
} from '../../../../../shared/skills/sharing/agent-skill-sharing-contract'
import {
  SkillsCancelInstallParams,
  SkillsDiscoverParams,
  SkillsGetInstallProgressParams
} from '../../../../../shared/rpc-contract/skills/skills-params'
import { unavailableWhileWslDistroStopped } from '../../../../skills/discovery/skill-discovery-stopped-wsl-roots'
import { runAsWslUserAct, wslDistroForPath } from '../../../../wsl/filesystem/wsl-unc-access-gate'

// Use the same target resolution for discovery and delete-plan roots, including WSL.
export function resolveDiscoveryTarget(
  params: z.infer<typeof SkillDiscoveryTargetSchema>,
  runtime: Pick<MioRuntimeService, 'resolveProjectRuntimeForWorktree'>,
  options: { refuseStoppedWslDistro?: boolean } = {}
) {
  const target = params.projectRuntime
    ? params
    : {
        ...params,
        projectRuntime: runtime.resolveProjectRuntimeForWorktree(params.worktreeId)
      }
  return resolveSkillDiscoveryTarget(target, options)
}

// A caller naming only the workspace gets its folder from the host, which refuses SSH workspaces like desktop.
async function withWorkspaceCwd(
  params: z.infer<typeof SkillsDiscoverParams>,
  runtime: Pick<MioRuntimeService, 'resolveRuntimeFileTarget'>
): Promise<z.infer<typeof SkillsDiscoverParams>> {
  if (params.cwd?.trim() || !params.worktreeId) {
    return params
  }
  const target = await runtime.resolveRuntimeFileTarget(`id:${params.worktreeId}`)
  if (parseExecutionHostId(target.executionHostId)?.kind === 'ssh') {
    throw new Error('Skill discovery is unavailable for SSH hosts.')
  }
  return { ...params, cwd: target.worktree.path }
}

// A bot's chats also load its linked projects' skills, so its home lists them as chat does.
function withBotLinkedSkills(
  target: ResolvedSkillDiscoveryTarget,
  linkedSkillsFolder: string | null
): ResolvedSkillDiscoveryTarget {
  return linkedSkillsFolder && target.kind === 'native-host'
    ? { ...target, linkedSkillsFolder }
    : target
}

function skillDeleteDependencies(
  runtime: Pick<MioRuntimeService, 'listRepos' | 'resolveSkillDiscoveryProviderRoots'>
): SkillDeleteRequestDependencies {
  return {
    repos: () => runtime.listRepos(),
    resolveProviderRootOverrides: (target) => runtime.resolveSkillDiscoveryProviderRoots(target),
    userDataPath: getAppEnvironment().getPath('userData')
  }
}

export const SKILL_METHODS = [
  workspaceMethod('skills.discover', SkillsDiscoverParams, async (params, { runtime }) =>
    unavailableWhileWslDistroStopped(async () => {
      // Resolve WSL preferences on the executing host; remote clients provide workspace identity, not trusted runtime absence.
      const resolvedTarget = withBotLinkedSkills(
        await resolveDiscoveryTarget(await withWorkspaceCwd(params, runtime), runtime, {
          refuseStoppedWslDistro: true
        }),
        runtime.botLinkedSkillsFolderOfHome(params.worktreeId)
      )
      return discoverSkillsOnTarget(resolvedTarget, runtime.listRepos(), {
        providerRootOverrides: await runtime.resolveSkillDiscoveryProviderRoots(resolvedTarget),
        refresh: params.refresh === true
      })
    }, params.sourceKinds)
  ),
  workspaceMethod('skills.previewDelete', SkillDeleteRequestSchema, async (params, { runtime }) =>
    previewSkillDeleteRequest(
      params,
      await resolveDiscoveryTarget(params.target ?? {}, runtime),
      skillDeleteDependencies(runtime)
    )
  ),
  skillsAdminMethod('skills.delete', SkillDeleteRequestSchema, async (params, { runtime }) =>
    runSkillDeleteRequest(
      params,
      await resolveDiscoveryTarget(params.target ?? {}, runtime),
      skillDeleteDependencies(runtime)
    )
  ),
  // The host plans Mio's skills on its own disk; a paired client never sends a WSL target.
  workspaceMethod('skills.planBundledMio', BundledSkillPlanRequestSchema, (params, { runtime }) =>
    runtime.planLocalBundledSkills(params)
  ),
  skillsAdminMethod(
    'skills.executeBundledMio',
    BundledSkillExecuteRequestSchema,
    (params, { runtime }) => runtime.executeLocalBundledSkills(params)
  ),
  skillsAdminMethod(
    'skills.autoUpdateBundledMio',
    BundledSkillAutoUpdateRequestSchema,
    (params, { runtime }) => runtime.autoUpdateLocalBundledSkills(params)
  ),
  skillsAdminMethod(
    'skills.share',
    AgentSkillShareRequestSchema,
    async (params, { runtime, signal, clientKind }) => {
      runtime.assertAgentSkillSharingAllowed()
      if (clientKind !== undefined) {
        throw new AgentSkillSharingError(
          AGENT_SKILL_SHARING_UNSUPPORTED_ENVIRONMENT_CODE,
          'Publishing skills through a paired client is not supported. Run the command from Mio on the machine that stores the skills.'
        )
      }
      const resolvedTarget = await resolveDiscoveryTarget(params.target ?? {}, runtime)
      if (resolvedTarget.kind !== 'native-host') {
        throw new AgentSkillSharingError(
          AGENT_SKILL_SHARING_UNSUPPORTED_ENVIRONMENT_CODE,
          'Publishing skills from a forwarded WSL session is not supported yet. Run the command from Mio on the machine that stores the skills.'
        )
      }
      // Sharing named skills is a user act: it may start the workspace's distro.
      const discover = async (readStoppedWslRootsFor?: { distros: readonly string[] }) =>
        runAsWslUserAct(
          resolvedTarget.cwd ? wslDistroForPath(resolvedTarget.cwd) : null,
          async () =>
            discoverSkillsOnTarget(resolvedTarget, runtime.listRepos(), {
              providerRootOverrides:
                await runtime.resolveSkillDiscoveryProviderRoots(resolvedTarget),
              refresh: true,
              ...(readStoppedWslRootsFor ? { readStoppedWslRootsFor } : {})
            })
        )
      // Selectors name skills, not folders: when one is missing, start only the distros left unread.
      let discovered = await discover()
      const unreadDistros = [
        ...new Set(
          discovered.sources.flatMap((source) =>
            source.skippedReason === 'unavailable' ? (wslDistroForPath(source.path) ?? []) : []
          )
        )
      ]
      if (
        unreadDistros.length > 0 &&
        !params.skillSelectors.every((selector) =>
          discovered.skills.some((skill) => skill.id === selector || skill.name === selector)
        )
      ) {
        discovered = await discover({ distros: unreadDistros })
      }
      return runtime.publishDiscoveredSkillsFromAgent(params, discovered.skills, signal)
    }
  ),
  skillsAdminMethod(
    'skills.install',
    SkillInstallRequestSchema,
    async (params, { runtime, signal, clientCapabilities }) => {
      const result = await runtime.installSharedSkillRequest(params, signal)
      if (
        result.status === 'cancelled' &&
        !clientCapabilities?.includes(SKILL_INSTALL_RESULT_V2_CAPABILITY)
      ) {
        return {
          ...result,
          status: 'failed' as const,
          errmiotegory: result.failure?.code ?? 'skill-install-cancelled',
          failure: undefined
        }
      }
      return result
    }
  ),
  skillsAdminMethod(
    'skills.installBundle',
    SkillBundleInstallRequestSchema,
    (params, { runtime, signal }) => runtime.installSharedSkillBundleRequest(params, signal)
  ),
  skillsAdminMethod('skills.cancelInstall', SkillsCancelInstallParams, (params, { runtime }) => ({
    cancelled: runtime.cancelSharedSkillInstall(params.operationId)
  })),
  workspaceMethod(
    'skills.getInstallProgress',
    SkillsGetInstallProgressParams,
    (params, { runtime }) => {
      const progress = runtime.getSharedSkillInstallProgress(params.operationId)
      return progress ? SkillBundleInstallProgressSchema.parse(progress) : null
    }
  ),
  workspaceMethod(
    'skills.previewInstall',
    SkillInstallPreviewRequestSchema,
    (params, { runtime }) => runtime.previewSharedSkillInstallRequest(params)
  ),
  skillsAdminMethod('skills.removeInstall', SkillRemoveRequestSchema, (params, { runtime }) =>
    runtime.removeSharedSkillInstallRequest(params)
  ),
  workspaceMethod('skills.listManagedInstalls', null, (_params, { runtime }) =>
    runtime.listManagedSkillInstalls()
  ),
  skillsAdminMethod('skills.beginUpload', SkillUploadBeginRequestSchema, (params, { runtime }) =>
    runtime.beginSkillUpload(params)
  ),
  skillsAdminMethod('skills.uploadChunk', SkillUploadChunkRequestSchema, (params, { runtime }) =>
    runtime.appendSkillUploadChunk(params)
  ),
  skillsAdminMethod('skills.commitUpload', SkillUploadCommitRequestSchema, (params, { runtime }) =>
    runtime.commitSkillUpload(params.uploadId)
  ),
  skillsAdminMethod('skills.cancelUpload', SkillUploadCommitRequestSchema, (params, { runtime }) =>
    runtime.cancelSkillUpload(params.uploadId)
  )
]
