import { claudeBotSessionOptions } from './claude-bot-session-options'
import { withSessionMcpToolsEnv } from '../../../mcp-servers/session-mcp-tools'
import type { ClaudeAccountRecipe } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-acquired-account'
import {
  followsDesktopClaudeSelection,
  claudeAccountProbe,
  claudeTargetEnv,
  prepareClaudeLaunchAccount,
  prepareClaudeTarget
} from './claude-launch-account'
import { activeProviderContext } from '../../../../shared/agent-session/conversation-context/agent-session-provider-context'
import { getClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { requireLegacyAgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { keptClaudeAgentAccountHome } from '../../relay/claude-kept-agent-account'
import type { Options as ClaudeAgentSdkOptions } from '@anthropic-ai/claude-agent-sdk'
import {
  claudeStructuredPermissionOptions,
  type ClaudePermissionOptions
} from './claude-structured-permission-options'
import {
  agentSessionProviderHandleKey,
  agentSessionProviderHandleRoot,
  claudeProviderHandleLeafUuid
} from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { resolveClaudeChildEnvSources, type ClaudeEnvDeps } from './claude-structured-child-env'
import {
  resolveClaudeStructuredInvocation,
  type ClaudeStructuredInvocation,
  type ClaudeStructuredLaunchPartDeps
} from './claude-structured-invocation'
import { withClaudeArtifactDefault } from './claude-artifact-env'
import { CLAUDE_DEFAULT_SETTING_SOURCES, claudeDiscoveryOptions } from './claude-discovery-options'
import { claudeInChromeDefaultArgs } from '../../configuration/claude-in-chrome-default'
import { claudeConfigDirEnvPatch } from './claude-config-dir-pin'
import { claudeOwnServerNames } from '../../../bots/bot-tools-claude'
import {
  deliverHostMcpServers,
  noteSessionIgnoresHostMcp
} from '../../../mcp-servers/session-host-mcp-delivery'
import { noteClaudeMcpConfigRefused } from '../../../mcp-servers/mcp-agent-problems'
import type { ClaudeCliFlagCheck } from '../../cli-capabilities/claude-cli-flag-support'
import { resolveClaudeLaunchFlags } from './claude-structured-launch-flags'
import { withNativeChatVisualsEnv } from '../../../native-chat/conversation-files/native-chat-visuals-delivery'
import { claudeLaunchResumesTranscript, claudeResumeCheck } from './claude-structured-launch-home'
import type { ReadOnlySessionMode } from '../../../bots/bot-look-around-policy'
import type { StructuredAgentLaunchPartResolver } from '../../../runtime/agent-session/launch/structured-agent-launch-composition'
import { claudeSessionIdForMioSession } from '../lifecycle/claude-structured-session-id'
import {
  pendingAgentSessionRewindFork,
  type AgentSessionRewindFork
} from '../../../../shared/agent-session/lifecycle/rewind/agent-session-rewind'

export const CLAUDE_SESSION_STATE_EVENTS_ENV = 'CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS'

export type ClaudeStructuredSdkOptions = Pick<
  ClaudeAgentSdkOptions,
  | 'includePartialMessages'
  | 'systemPrompt'
  | 'settingSources'
  | 'supportedDialogKinds'
  | 'additionalDirectories'
  | 'plugins'
  | 'model'
  | 'effort'
  | 'allowDangerouslySkipPermissions'
  | 'settings'
  | 'sessionId'
  | 'resume'
  | 'resumeSessionAt'
  | 'forkSession'
> &
  ClaudePermissionOptions & { promptSuggestions?: boolean } & Awaited<
    ReturnType<typeof claudeBotSessionOptions>
  >

/** Replay acknowledgements require an explicit flag; the SDK supplies the other transport flags. */
export const CLAUDE_STRUCTURED_BASE_OPTIONS: ClaudeStructuredSdkOptions = {
  includePartialMessages: true,
  // Keep the SDK on Claude Code's own system-prompt contract.
  systemPrompt: { type: 'preset', preset: 'claude_code' },
  settingSources: [...CLAUDE_DEFAULT_SETTING_SOURCES],
  supportedDialogKinds: [],
  extraArgs: { 'replay-user-messages': null }
}

export type ClaudeStructuredLaunch = {
  /** Always Mio's resolved user CLI: the SDK's bundled binaries are excluded from the install. */
  pathToClaudeCodeExecutable: string
  prefixArgs?: readonly string[]
  /** The launch carries grants this run issued; it keeps today's launch and is never relayed. */
  appBoundGrants?: true
  account?: ClaudeStructuredInvocation['account']
  options: ClaudeStructuredSdkOptions
  cwd: string
  env?: Record<string, string>
  envToDelete?: readonly string[]
  claudeConfigDir: string
  accountRecipe?: ClaudeAccountRecipe
  providerSessionId: string
  /** The previous head leaf, carried into the publication link; never a resume argument. */
  resumeLeafUuid: string | null
  /** Whether this launch resumes an existing Claude transcript. */
  resumesTranscript: boolean
  /** Version-gated flag and control support of the CLI this launch runs. */
  cliFlag: ClaudeCliFlagCheck
  /** Chain identity is independent of whether a transcript exists to resume. */
  continuesChain: boolean
  /** The name of the program the user's Command runs, never its arguments; absent for the stock CLI. */
  configuredProgram?: string
  /** Chain head replaced by this rewind fork. */
  forkedFromKey?: string
  /** The session may only read; its permission requests are refused, never prompted. */
  readOnly?: ReadOnlySessionMode | null
  /** Host opt-in for Claude's native `precomputeCompactionEnabled` flag; false disables it at spawn,
   *  true enables it after startup settings unless a non-flag Claude settings source opted out. */
  backgroundCompaction?: boolean
}

export function claudeStructuredLaunchPart(
  deps: ClaudeStructuredLaunchPartDeps
): StructuredAgentLaunchPartResolver<ClaudeStructuredLaunch> {
  return async (basis, identity) => {
    const { record } = basis
    const keptAccountHome = keptClaudeAgentAccountHome(record)
    const accountHome = keptAccountHome ?? requireLegacyAgentSessionAccountHome(record.accountHome)
    const router = getClaudeProfileRouter()
    const active = activeProviderContext(record)
    const head = active.head?.handle ?? null
    if (
      head &&
      (!identity.providerHandle ||
        agentSessionProviderHandleRoot(identity.providerHandle) !==
          agentSessionProviderHandleRoot(head))
    ) {
      throw new Error('claude durable resume identity changed before spawn')
    }
    const fork = pendingAgentSessionRewindFork(record.rewind, head?.nativeId)
    const providerSessionId = fork
      ? fork.sessionId
      : head
        ? head.nativeId
        : claudeSessionIdForMioSession(
            identity.sessionId,
            active.pendingClear ? record.providerContextBoundary?.operationId : undefined
          )
    const continuesChain = head?.nativeId === providerSessionId
    const cwd = await basis.launchDirectory()
    const envDeps: ClaudeEnvDeps & Pick<ClaudeStructuredLaunchPartDeps, 'resolveAuthPolicy'> = {
      ...(deps.resolveCommand ? { resolveCommand: deps.resolveCommand } : {}),
      resolveEnv: () => basis.launchEnv(),
      resolveInheritedEnv: basis.baseEnvironment,
      refreshEnvironmentAfterMiss: basis.refreshAfterMissingProgram,
      resolveWorkingDirectory: () => cwd,
      resolveAuthPolicy: deps.resolveAuthPolicy
    }
    const sources = await resolveClaudeChildEnvSources(envDeps)
    const followDesktopSelection =
      !keptAccountHome && (await followsDesktopClaudeSelection(sources.overlay))
    const { targetAccount } = basis
    const bound = targetAccount
      ? await prepareClaudeTarget(
          router,
          basis,
          sources,
          Boolean(keptAccountHome),
          followDesktopSelection
        )
      : undefined
    // Overlap the version probe with remaining launch preparation.
    const probeLaunch = await claudeAccountProbe(
      sources,
      cwd,
      router,
      accountHome.path,
      followDesktopSelection,
      bound
    )
    const launchFlags = resolveClaudeLaunchFlags(
      { ...deps, prepareVisuals: basis.visuals },
      record.sessionId,
      probeLaunch
    )
    const launchArgs = await deps.resolveLaunchArgs()
    const { thinkingDisplayArgs, visuals, promptSuggestions, refused } = await launchFlags
    noteClaudeMcpConfigRefused(refused.mcpConfig)
    // Refused, Mio's servers go nowhere this launch, so no list edit is this chat's.
    noteSessionIgnoresHostMcp(basis.record.sessionId, refused.mcpConfig)
    const { root: linkedRoot, projects } = await basis.linkedSkills()
    const discovery = claudeDiscoveryOptions({
      configuredArgs: launchArgs,
      ...(deps.attachmentDirectory ? { attachmentDirectory: deps.attachmentDirectory } : {}),
      visuals: visuals && {
        pluginDir: visuals.pluginDir,
        scratchDirectory: visuals.visuals.folder
      },
      linkedRoot
    })
    const permission = claudeStructuredPermissionOptions(basis.permissionMode ?? 'ask')
    // --resume fails without a transcript; --session-id collides with an existing one.
    const leafUuid = head && continuesChain ? claudeProviderHandleLeafUuid(head) : null
    const resumeCheck = claudeResumeCheck(record, {
      router,
      recordHome: accountHome.path,
      cwd,
      hasTranscript: deps.hasTranscript,
      followDesktopSelection
    })
    const resumes = async (claudeConfigDir: string): Promise<boolean> =>
      (head !== null || active.pendingClear) &&
      (await claudeLaunchResumesTranscript({
        ...resumeCheck,
        leafUuid,
        providerSessionId,
        claudeConfigDir,
        ephemeral: basis.readOnly !== null
      }))
    // Fixed homes can be checked before the final account-routing recheck.
    const resumedWithoutRouter =
      router || followDesktopSelection ? undefined : await resumes(accountHome.path)
    // Resolve auth after awaited launch preparation; account routing is rechecked below.
    const tools = await basis.toolServers()
    const {
      command,
      prefixArgs,
      env: invocationEnv
    } = await resolveClaudeStructuredInvocation(
      envDeps,
      (base) =>
        withNativeChatVisualsEnv(
          withSessionMcpToolsEnv(
            {
              ...withClaudeArtifactDefault(base),
              // The turn translator relies on Claude's authoritative idle frame when no result arrives.
              [CLAUDE_SESSION_STATE_EVENTS_ENV]: '1'
            },
            tools
          ),
          visuals?.visuals ?? null
        ),
      sources,
      { runtimeOnPath: false }
    )
    const env = bound ? claudeTargetEnv(invocationEnv, bound) : invocationEnv
    const accountRecipe =
      bound ??
      (await prepareClaudeLaunchAccount(router, env, accountHome.path, followDesktopSelection))
    const launchHome = accountRecipe.home
    // Read the config of the account directory the spawn pins, as session acquisition does.
    const chromeArgs = await claudeInChromeDefaultArgs(
      { ...env, ...claudeConfigDirEnvPatch(launchHome, { env }) },
      [...prefixArgs, ...launchArgs]
    )
    const resumesTranscript = resumedWithoutRouter ?? (await resumes(launchHome))
    if (fork?.throughEntryId && !resumesTranscript) {
      // Fork sources must pass the same account-history check as resumes.
      await claudeLaunchResumesTranscript({
        ...resumeCheck,
        leafUuid: fork.throughEntryId,
        providerSessionId: fork.sourceSessionId,
        claudeConfigDir: launchHome
      })
    }
    // The host list's servers the launch account's own Claude config doesn't already name.
    const launchEnv = { ...env, ...claudeConfigDirEnvPatch(launchHome, { env }) }
    const delivered = await deliverHostMcpServers(record.sessionId, 'Claude Code', tools, () =>
      claudeOwnServerNames(launchEnv.CLAUDE_CONFIG_DIR?.trim() || null, cwd)
    )
    return {
      launch: {
        pathToClaudeCodeExecutable: command,
        prefixArgs,
        account: accountRecipe.route === 'managed' ? 'managed' : 'system',
        accountRecipe,
        options: {
          ...CLAUDE_STRUCTURED_BASE_OPTIONS,
          ...permission,
          ...discovery,
          ...(await claudeBotSessionOptions(basis, projects, delivered, refused, launchHome)),
          ...(promptSuggestions ? { promptSuggestions } : {}),
          extraArgs: {
            ...discovery.extraArgs,
            ...CLAUDE_STRUCTURED_BASE_OPTIONS.extraArgs,
            ...permission.extraArgs,
            ...thinkingDisplayArgs,
            ...chromeArgs
          },
          // Claude owns where a resumed conversation continues; the stored leaf is Mio's bookkeeping.
          ...(resumesTranscript
            ? { resume: providerSessionId }
            : { sessionId: providerSessionId, ...(fork ? claudeRewindForkOptions(fork) : {}) })
        },
        claudeConfigDir: launchHome,
        providerSessionId,
        resumeLeafUuid: resumesTranscript ? leafUuid : null,
        resumesTranscript,
        cliFlag: async (flag, ...budget) =>
          deps.cliFlags ? deps.cliFlags.check(flag, probeLaunch, ...budget) : 'unknown',
        continuesChain,
        readOnly: basis.readOnly,
        ...(deps.backgroundCompaction !== undefined
          ? { backgroundCompaction: deps.backgroundCompaction() }
          : {}),
        // A token this app's tool relay issued for this run ends with it, so the agent does too.
        ...(tools.appBound ? { appBoundGrants: true as const } : {}),
        ...(sources.configuredProgram ? { configuredProgram: sources.configuredProgram } : {}),
        ...(fork && head && !continuesChain
          ? { forkedFromKey: agentSessionProviderHandleKey(head) }
          : {})
      },
      env,
      inheritedEnvToDelete: refused.envToDelete,
      // The agent runtime follows Mio's CLI directory on PATH so another mio cannot shadow it.
      cliRuntimeCommand: command
    }
  }
}

/** Until Claude writes the rewind's session, each launch forks it from the kept conversation. */
function claudeRewindForkOptions(
  fork: AgentSessionRewindFork
): Pick<ClaudeStructuredSdkOptions, 'resume' | 'resumeSessionAt' | 'forkSession'> {
  return fork.throughEntryId
    ? { resume: fork.sourceSessionId, resumeSessionAt: fork.throughEntryId, forkSession: true }
    : {}
}
