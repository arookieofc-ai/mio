import { isTuiAgentEnabled } from '../../../shared/agent-launch/catalog/tui-agent-selection'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import { wslDistroForCommand } from '../../../shared/file-access/wsl-paths'
import { mergeCommandEnvironment } from '../../../shared/shell/launch/command-environment'
import { getCommitMessageAgentSpec } from '../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { runGenerationRequest } from '../../text-generation/agent-generation-request'
import { prepareTextGenerationAccountEnv } from '../../text-generation/execution/commit-message-agent-environment'
import { spawnSourceControlAgent } from '../../text-generation/execution/source-control-agent-launch'
import { cancelLocalGeneration } from '../../text-generation/execution/source-control-generation-lanes'
import { structuredAgentSettingsEnv } from '../agent-session/environment/structured-agent-launch-env'
import type { RuntimeStore } from '../construction/runtime-store-contract'

type WorkspaceTextGenerationHost = {
  requireStore: () => Pick<RuntimeStore, 'getSettings'>
  getCommitMessageAgentEnvironmentResolvers: () => Parameters<
    typeof prepareTextGenerationAccountEnv
  >[1]
}

export async function generateWorkspaceText(
  host: WorkspaceTextGenerationHost,
  {
    agent,
    cwd,
    distro,
    operation,
    runId,
    prompt,
    signal
  }: {
    agent: 'codex' | 'claude'
    cwd: string
    distro?: string | null
    operation: 'architecture' | 'editor-inline'
    runId: string
    prompt: string
    signal: AbortSignal
  }
) {
  const settings = host.requireStore().getSettings()
  const spec = getCommitMessageAgentSpec(agent)
  if (!spec || !isTuiAgentEnabled(agent, settings.disabledTuiAgents)) {
    throw new Error('Generation agent unavailable')
  }
  const wslDistro = distro ?? wslDistroForCommand(cwd) ?? undefined
  const account = await waitForPromiseWithSignal(
    prepareTextGenerationAccountEnv(
      agent,
      host.getCommitMessageAgentEnvironmentResolvers(),
      wslDistro ? { runtime: 'wsl', wslDistro } : { runtime: 'host' }
    ),
    signal
  )
  if (!account.ok) {
    throw new Error('Generation agent account unavailable')
  }
  const env = wslDistro
    ? account.env
    : mergeCommandEnvironment(
        account.env,
        structuredAgentSettingsEnv(agent, settings),
        process.platform
      )
  const cancel = () => cancelLocalGeneration(operation, cwd, runId)
  signal.throwIfAborted()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const result = await runGenerationRequest({
      params: {
        agentId: agent,
        model: spec.defaultModelId,
        usesMioDefaultModel: true,
        agentCommandOverride: settings.agentCmdOverrides?.[agent]
      },
      prompt,
      toolFree: true,
      target: { kind: 'local', cwd, laneId: runId, env, wslDistro },
      operation: operation,
      spawnAgent: spawnSourceControlAgent,
      shouldExecute: () => !signal.aborted
    })
    signal.throwIfAborted()
    if (!result.success) {
      throw new Error('Text generation failed')
    }
    return result.rawOutput
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}
