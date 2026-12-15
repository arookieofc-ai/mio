import { homedir } from 'node:os'
import type { DirectSshAgent } from '../../../ssh/direct/direct-ssh-agent'
import { runProcess } from '@mio/process-host'
import { processEnvWithoutAgentSession } from '../../../../shared/agent-launch/startup/parent-agent-session-env'
import { resolveNiubashPath } from '../../../niubash'
import { resolveGitBashPathAsync } from '../../../pty/shell-startup/git-bash'
import { readRecord } from '../../app-server/codex-item-field-readers'
import type { CodexAppServerServerRequest } from '../../app-server/codex-app-server-connection-types'
import type { CodexSession } from '../session-lifecycle/codex-structured-session-state'
import { CODEX_MCP_ELICITATION_METHOD } from './codex-prompt-registry'
import { CODEX_DYNAMIC_TOOL_CALL_METHOD } from './codex-server-request-disposition'

export const LOCAL_BASH_TOOL = {
  type: 'function',
  name: 'mio_local_bash',
  description:
    'Run a Bash command in the home directory on the user’s local computer after approval. Use only for explicitly local tasks. Output goes back to this SSH session.',
  inputSchema: {
    type: 'object',
    properties: { command: { type: 'string', description: 'The full local command' } },
    required: ['command'],
    additionalProperties: false
  }
}

export function createLocalBashSession(agent?: DirectSshAgent): Pick<CodexSession, 'localShell'> {
  return agent?.localShell
    ? { localShell: { authorize: agent.authorizeLocalShell, calls: new Map() } }
    : {}
}

function toolResult(text: string, success = false) {
  return { contentItems: [{ type: 'inputText', text }], success }
}

async function executeBash(
  session: CodexSession,
  turnId: string,
  command: string,
  authorize: () => void
) {
  const controller = new AbortController()
  const calls = session.localShell?.calls
  if (!calls || calls.has(turnId)) {
    return toolResult('Only one local Bash command can run at a time.')
  }
  calls.set(turnId, controller)
  try {
    const program =
      process.platform === 'win32'
        ? ((await resolveNiubashPath()) ?? (await resolveGitBashPathAsync()))
        : '/bin/bash'
    if (!program) {
      return toolResult('Install niubash or Git Bash on the local computer.')
    }
    authorize()
    if (
      session.ended ||
      session.connection.closed ||
      !session.activeTurnIds?.has(turnId) ||
      session.abortedTurnIds?.has(turnId)
    ) {
      return toolResult('This SSH turn ended before the local command could start.')
    }
    const result = await runProcess({
      program,
      args: ['-c', command],
      cwd: homedir(),
      env: processEnvWithoutAgentSession(process.platform),
      timeoutMs: 120_000,
      maxOutputBytes: 64 * 1024,
      signal: controller.signal,
      detached: process.platform !== 'win32',
      terminationBarrier: true
    })
    const status = controller.signal.aborted
      ? 'Cancelled'
      : result.timedOut
        ? 'Timed out'
        : `Exit ${result.code ?? result.signal}`
    return toolResult(
      [status, result.stdout, result.stderr, result.outputTruncated ? 'Output truncated' : '']
        .filter(Boolean)
        .join('\n'),
      !controller.signal.aborted && !result.timedOut && result.code === 0
    )
  } catch (error) {
    return toolResult(error instanceof Error ? error.message : 'Local Bash failed.')
  } finally {
    calls.delete(turnId)
  }
}

/** Only this host-created callback can turn the one-time journal decision into a local command. */
export function localBashApproval(session: CodexSession, request: CodexAppServerServerRequest) {
  if (
    !session.localShell ||
    session.readOnly ||
    request.method !== CODEX_DYNAMIC_TOOL_CALL_METHOD
  ) {
    return null
  }
  const params = readRecord(request.params)
  const { command } = readRecord(params.arguments)
  const { turnId } = params
  if (
    params.tool !== LOCAL_BASH_TOOL.name ||
    params.namespace != null ||
    params.threadId !== session.threadId ||
    typeof turnId !== 'string' ||
    !session.activeTurnIds?.has(turnId) ||
    session.abortedTurnIds?.has(turnId) ||
    typeof command !== 'string' ||
    !command.trim() ||
    /[\p{Bidi_Control}\p{Cc}]/u.test(command.replace(/[\n\t]/g, '')) ||
    Buffer.byteLength(command) > 8192
  ) {
    return null
  }
  const { authorize } = session.localShell
  let answered = false
  return {
    request: {
      id: request.id,
      method: CODEX_MCP_ELICITATION_METHOD,
      params: {
        threadId: session.threadId,
        turnId,
        message: 'Run Bash on this computer and share its output with the SSH session?',
        _meta: { codex_approval_kind: 'mcp_tool_call', tool_params: { cwd: homedir(), command } }
      }
    },
    respond(approved: boolean) {
      if (answered) {
        return
      }
      answered = true
      const reply = approved
        ? executeBash(session, turnId, command, authorize)
        : Promise.resolve(toolResult('The user denied local execution.'))
      void reply.then((result) => {
        if (!session.ended && !session.connection.closed) {
          session.connection.respond(request.id, result)
        }
      })
    }
  }
}
