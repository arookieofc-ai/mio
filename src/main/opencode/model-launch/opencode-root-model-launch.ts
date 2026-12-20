import type { AgentStartupShell } from '../../../shared/agent-launch/startup/tui-agent-startup-shell'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import { deleteEnvKeys } from '../../provider-process/provider-process-launch'
import { resolveCommandOnLocalPath } from '../../ipc/command-path/command-path-resolver'
import { resolveOpenCodeLaunchModelConfig } from './opencode-launch-model-config'
import { probeOpenCodeLaunchModelContext } from './opencode-launch-model-context'
import { isVerifiedOpenCodeConfigModelVersion } from './opencode-model-version-policy'
import { planOpenCodeRootModelRewrite } from './opencode-root-model-overlay'

/** Moves a root `--model` into the launch's config overlay; anything it cannot apply stays as typed. */
export async function applyOpenCodeRootModelOverlay(options: {
  command: string
  shell: AgentStartupShell
  version: string | null
  launchEnv: Record<string, string>
  /** The environment the launch actually inherits, so an existing overlay is extended, not replaced. */
  probeEnv: Record<string, string>
  envToDelete: string[]
  cwd?: string
  /** The startup prompt Mio quoted onto the command, when it is still there. */
  promptBody?: string
}): Promise<string> {
  if (!isVerifiedOpenCodeConfigModelVersion(options.version)) {
    return options.command
  }
  const rewrite = planOpenCodeRootModelRewrite(options.command, options.shell, options.promptBody)
  if (!rewrite) {
    return options.command
  }
  const executable =
    rewrite.probeExecutable && options.cwd
      ? await resolveCommandOnLocalPath(rewrite.probeExecutable, {
          env: options.probeEnv,
          cwd: options.cwd
        }).catch(() => null)
      : null
  const context =
    executable && options.cwd
      ? await probeOpenCodeLaunchModelContext({
          executable,
          cwd: options.cwd,
          env: options.probeEnv
        }).catch(() => null)
      : null
  const configContent = resolveOpenCodeLaunchModelConfig({
    configContent: readEnvironmentVariable(options.probeEnv, 'OPENCODE_CONFIG_CONTENT'),
    primaryAgent: context?.primaryAgent,
    model: rewrite.model
  })
  if (configContent === null) {
    return options.command
  }
  deleteEnvKeys(options.launchEnv, ['OPENCODE_CONFIG_CONTENT'])
  options.launchEnv.OPENCODE_CONFIG_CONTENT = configContent
  for (let i = options.envToDelete.length - 1; i >= 0; i--) {
    const name = options.envToDelete[i]
    if ((process.platform === 'win32' ? name.toUpperCase() : name) === 'OPENCODE_CONFIG_CONTENT') {
      options.envToDelete.splice(i, 1)
    }
  }
  return rewrite.command
}
