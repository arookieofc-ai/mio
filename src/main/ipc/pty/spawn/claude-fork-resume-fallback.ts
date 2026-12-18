import {
  buildAgentResumeLaunchCommand,
  findClaudeExecutableIndex
} from '../../../../shared/agent-launch/startup/agent-resume-launch-command'
import { getAgentForkArgv } from '../../../../shared/agent-launch/startup/agent-resume-argv'
import {
  tokenizeStartupCommand,
  type AgentStartupShell
} from '../../../../shared/agent-launch/startup/tui-agent-startup-shell'
import {
  normalizeProviderSessionId,
  type AgentProviderSessionMetadata
} from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { PtySpawnLaunchOptionsInput } from './spawn-options-assembly'

type ForkResumeInput = Pick<
  PtySpawnLaunchOptionsInput,
  'codexRuntime' | 'expectedWslDistro' | 'cwd'
> & {
  args: Pick<
    PtySpawnLaunchOptionsInput['args'],
    'connectionId' | 'launchConfig' | 'resumeProviderSession'
  >
}

/** Reopen the parent's copy when a transcript-less Claude fork resumes (#72389); unreadable keeps as built. */
export async function withClaudeForkResumeFallback(
  input: ForkResumeInput,
  command: string | undefined,
  agent: string | undefined,
  shell: AgentStartupShell
): Promise<string | undefined> {
  const parentId = normalizeProviderSessionId(input.args.launchConfig?.forkParentSessionId)
  const session = input.args.resumeProviderSession
  if (
    !command ||
    agent !== 'claude' ||
    !parentId ||
    !session ||
    session.key !== 'session_id' ||
    session.id === parentId ||
    input.args.connectionId
  ) {
    return command
  }
  const tokenized = tokenizeStartupCommand(command, shell)
  if (!tokenized.ok || findClaudeExecutableIndex(tokenized.tokens, shell) === -1) {
    return command
  }
  const parentForkArgv = getAgentForkArgv('claude', { key: 'session_id', id: parentId })
  return parentForkArgv && (await claudeTranscriptAbsent(input, session))
    ? buildAgentResumeLaunchCommand('claude', command, parentForkArgv, shell)
    : command
}

async function claudeTranscriptAbsent(
  input: ForkResumeInput,
  session: AgentProviderSessionMetadata
): Promise<boolean> {
  const wslDistro = input.expectedWslDistro?.trim() || null
  try {
    if (input.codexRuntime === 'wsl' || wslDistro) {
      if (!wslDistro || !session.transcriptPath) {
        return false
      }
      const { isWslDistroRunning } =
        await import('../../../wsl/discovery/wsl-background-distro-gate')
      if (!(await isWslDistroRunning(wslDistro))) {
        return false
      }
    }
    const { resolveSessionFilePath } = await import('../../../native-chat/session-file-resolver')
    const transcript = await resolveSessionFilePath('claude', session.id, {
      cwd: input.cwd,
      hostOnly: true,
      strictErrors: true,
      transcriptPath: session.transcriptPath,
      ...(wslDistro ? { wslDistro } : {})
    })
    return transcript === null
  } catch {
    return false
  }
}
