import type { AgentStartupPlanInputs } from '../../../shared/agent-launch/startup/agent-startup-plan-inputs'
import {
  overlayEnvironmentVariables,
  readEnvironmentVariable
} from '../../../shared/shell/launch/environment-overlay'
import {
  buildAgentDraftLaunchPlan,
  buildAgentStartupPlan,
  type AgentStartupPlan
} from '../../../shared/agent-launch/startup/tui-agent-startup'
import { planStartupWithPromptCandidate } from '../../../shared/agent-launch/startup/startup-line-prompt-carry'
import { buildSleepingAgentLaunchConfig } from '../../../shared/agent-session/lifecycle/resume/sleeping-agent-launch-config'
import type { SleepingAgentLaunchConfig } from '../../../shared/agent-session/lifecycle/agent-session-resume'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import { probeOpenCodeLaunchModelContext } from './opencode-launch-model-context'
import {
  isOpenCodeLaunchEffort,
  resolveOpenCodeLaunchModelConfig
} from './opencode-launch-model-config'
import {
  isVerifiedOpenCodeConfigModelVersion,
  isVerifiedOpenCodeLegacyModelVersion
} from './opencode-model-version-policy'
import {
  getTuiAgentLaunchCommand,
  TUI_AGENT_CONFIG
} from '../../../shared/agent-launch/catalog/tui-agent-config'
import { applyManagedDataAccountEnvironment } from '../../managed-data-accounts/launch-environment'
import { OrchestrationError } from '../../runtime/orchestration/orchestration-error'
import { probeOpenCodeLaunchCapabilities } from './opencode-launch-capabilities'
import { resolveOpenCodeDirectModelExecutable } from './opencode-model-executable'
import {
  OPENCODE_MODEL_CONFIG_REFUSAL,
  OPENCODE_MODEL_TRANSPORT_REFUSAL,
  OPENCODE_MODEL_VERSION_REFUSAL
} from '../../../shared/agent-launch/choices/agent-launch-model-preferences'

type StartupScope = {
  inputs: AgentStartupPlanInputs
  cwd: string
  isWsl?: boolean
  hostIdentity?: string
  signal?: AbortSignal
}

function refuseModel(message = OPENCODE_MODEL_TRANSPORT_REFUSAL): never {
  throw new OrchestrationError('capability_unsupported', message)
}

export async function resolveOpenCodeModelLaunchRoute(
  options: Pick<StartupScope, 'inputs' | 'cwd' | 'hostIdentity'>
) {
  const { inputs } = options
  const command =
    inputs.cmdOverrides.opencode ||
    getTuiAgentLaunchCommand(TUI_AGENT_CONFIG.opencode, inputs.platform)
  const env: Record<string, string> = {}
  const launchEnvironment = overlayEnvironmentVariables(
    process.env,
    inputs.agentEnv,
    inputs.platform
  )
  for (const [key, value] of Object.entries(launchEnvironment)) {
    if (value !== undefined) {
      env[key] = value
    }
  }
  await applyManagedDataAccountEnvironment(env, { launchAgent: 'opencode' })
  const capabilities = await probeOpenCodeLaunchCapabilities({
    command,
    agent: 'opencode',
    cwd: options.cwd,
    env,
    hostIdentity: options.hostIdentity
  }).catch(() => null)
  const legacy = isVerifiedOpenCodeLegacyModelVersion(capabilities?.version)
  if (!legacy && !isVerifiedOpenCodeConfigModelVersion(capabilities?.version)) {
    refuseModel(OPENCODE_MODEL_VERSION_REFUSAL)
  }
  return { command, env, legacy }
}

export async function prepareOpenCodeModelStartupInputs(
  options: StartupScope
): Promise<{ inputs: AgentStartupPlanInputs; launchConfig?: SleepingAgentLaunchConfig }> {
  const { inputs } = options
  const model = inputs.sessionOptions?.model
  if (
    inputs.agent !== 'opencode' ||
    !Object.values(inputs.sessionOptions ?? {}).some((value) => value !== undefined)
  ) {
    return { inputs }
  }
  if (typeof model !== 'string' || model.trim().length === 0) {
    refuseModel()
  }
  const effort = inputs.sessionOptions?.effort
  if (
    (effort !== undefined && (!isOpenCodeLaunchEffort(effort) || model.includes('#'))) ||
    Object.entries(inputs.sessionOptions ?? {}).some(
      ([key, value]) => key !== 'model' && key !== 'effort' && value !== undefined
    ) ||
    inputs.isRemote ||
    options.isWsl ||
    inputs.platform !== process.platform ||
    options.signal?.aborted
  ) {
    refuseModel()
  }
  const { command, env, legacy } = await resolveOpenCodeModelLaunchRoute(options)
  // 1.x takes the model as a bare -m flag with no variant route.
  if (legacy) {
    return effort === undefined || effort === 'default'
      ? { inputs }
      : refuseModel(OPENCODE_MODEL_VERSION_REFUSAL)
  }
  if (inputs.agentArgs?.trim()) {
    refuseModel()
  }
  const executable = await resolveOpenCodeDirectModelExecutable({
    command,
    cwd: options.cwd,
    env
  }).catch(() => null)
  const context = executable
    ? await probeOpenCodeLaunchModelContext({
        executable,
        cwd: options.cwd,
        env,
        signal: options.signal
      }).catch(() => null)
    : null
  const configContent = resolveOpenCodeLaunchModelConfig({
    configContent: readEnvironmentVariable(env, 'OPENCODE_CONFIG_CONTENT', inputs.platform),
    primaryAgent: context?.primaryAgent,
    model,
    effort
  })
  if (configContent === null) {
    refuseModel(OPENCODE_MODEL_CONFIG_REFUSAL)
  }
  return {
    inputs: {
      ...inputs,
      agentArgs: '--standalone',
      agentEnv: overlayEnvironmentVariables(
        inputs.agentEnv,
        { OPENCODE_CONFIG_CONTENT: configContent },
        inputs.platform
      ),
      sessionOptions: undefined
    },
    launchConfig: buildSleepingAgentLaunchConfig({
      agentCommand: command,
      agentArgs: inputs.agentArgs,
      agentEnv: inputs.agentEnv
    })
  }
}

export async function buildExecutionHostAgentStartupPlan(
  options: StartupScope & {
    prompt: string
    promptDelivery?: 'auto-submit' | 'draft'
  }
) {
  const prepared = await prepareOpenCodeModelStartupInputs(options)
  if (prepared.launchConfig && options.promptDelivery === 'draft') {
    refuseModel()
  }
  const plan =
    options.promptDelivery === 'draft'
      ? buildAgentDraftLaunchPlan({ ...prepared.inputs, draft: options.prompt })
      : buildAgentStartupPlan({
          ...prepared.inputs,
          prompt: options.prompt,
          allowEmptyPromptLaunch: true
        })
  if (plan && prepared.launchConfig) {
    plan.launchConfig = prepared.launchConfig
    plan.sessionOptions = { ...options.inputs.sessionOptions }
  }
  return plan
}

export async function planExecutionHostStartupWithPromptCandidate(
  options: StartupScope & {
    prompt: string
    host: { shellName?: string; provesAgentInFront: boolean }
  }
): Promise<{ plan: AgentStartupPlan | null; promptCarried: boolean }> {
  const prepared = await prepareOpenCodeModelStartupInputs(options)
  const offered = planStartupWithPromptCandidate(prepared.inputs, options.prompt, options.host)
  if (offered.plan && prepared.launchConfig) {
    offered.plan.launchConfig = prepared.launchConfig
    offered.plan.sessionOptions = { ...options.inputs.sessionOptions }
  }
  return offered
}

export function assertOpenCodeModelLaunchPreferencesAbsent(
  agent: TuiAgent | undefined,
  preferences: Readonly<Record<string, unknown>> | undefined
): void {
  if (
    agent === 'opencode' &&
    Object.values(preferences ?? {}).some((value) => value !== undefined)
  ) {
    refuseModel()
  }
}
