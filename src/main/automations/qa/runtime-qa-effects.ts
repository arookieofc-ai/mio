import { createHash } from 'node:crypto'
import type { QaEffects } from './qa-engine'
import type { QaFeedback, QaRun, QaTicket } from '../../../shared/automations/qa-workflow'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import { runtimeFileSshTargetId } from '../../runtime/files/file-target'
import { runWorkflowCommand } from '../dispatch/workflow-command-shell'
import { ghExecFileAsync } from '../../git/command-runner/hosted-cli/gh-exec-file'
import { withGitHubOperationSlot } from '../../github/execution/github-operation-slots'

const DEFAULT_TEST_TIMEOUT_SECONDS = 15 * 60
const VERIFY_TIMEOUT_SECONDS = 30

export type RuntimeQaEffectsOptions = {
  runtime: Pick<MioRuntimeService, 'resolveRuntimeFileTarget'>
  testTimeoutSeconds?: number
  gh?: typeof ghExecFileAsync
}

export type RuntimeQaEffects = QaEffects & {
  marker(run: QaRun): string
}

type GitHubProject = Extract<NonNullable<QaRun['rule']['project']>, { provider: 'github' }>
type CommandTarget =
  | { type: 'local'; cwd: string }
  | { type: 'ssh'; cwd: string; connectionId: string }

function runMarkerSha(run: QaRun): string {
  const sha = run.test?.sha?.trim().toLowerCase()
  return sha && /^[0-9a-f]{7,64}$/.test(sha)
    ? sha
    : createHash('sha256').update(`${run.id}:${run.workspaceId}`).digest('hex')
}

function projectRepo(project: GitHubProject): string {
  const host = project.host.trim().toLowerCase() || 'github.com'
  if (!/^[a-z0-9.-]+$/.test(host)) {
    throw new Error('GitHub host is invalid.')
  }
  const owner = project.owner.trim()
  const repo = project.repo.trim()
  if (!owner || !repo || owner.includes('/') || repo.includes('/')) {
    throw new Error('GitHub project must include an owner and repository name.')
  }
  return `${owner}/${repo}`
}

function commandOutput(result: { stdout: string; stderr: string; error?: string | null }): string {
  return [result.stdout, result.stderr, result.error ?? '']
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n')
    .slice(-8000)
}

export function createRuntimeQaEffects(options: RuntimeQaEffectsOptions): RuntimeQaEffects {
  const gh = options.gh ?? ghExecFileAsync
  const testTimeoutSeconds = Math.max(1, options.testTimeoutSeconds ?? DEFAULT_TEST_TIMEOUT_SECONDS)

  async function resolveTarget(run: QaRun): Promise<CommandTarget> {
    const target = await options.runtime.resolveRuntimeFileTarget(`id:${run.workspaceId}`)
    if (target.worktree.path !== run.rule.cwd) {
      throw new Error('QA workspace path changed. Configure QA again for this workspace.')
    }
    const connectionId = runtimeFileSshTargetId(target)
    return connectionId
      ? { type: 'ssh', cwd: run.rule.cwd, connectionId }
      : { type: 'local', cwd: run.rule.cwd }
  }

  async function readHead(target: CommandTarget): Promise<string | undefined> {
    const result = await runWorkflowCommand(
      { command: 'git rev-parse --verify HEAD^{commit}', timeoutSeconds: VERIFY_TIMEOUT_SECONDS },
      target,
      new AbortController().signal
    )
    const sha = result.stdout.trim().split(/\s+/)[0]?.toLowerCase()
    return sha && /^[0-9a-f]{7,64}$/.test(sha) ? sha : undefined
  }

  const effects: RuntimeQaEffects = {
    async test(run) {
      const target = await resolveTarget(run)
      const result = await runWorkflowCommand(
        { command: run.rule.command, timeoutSeconds: testTimeoutSeconds },
        target,
        new AbortController().signal
      )
      const sha = await readHead(target)
      return {
        passed: result.exitCode === 0 && !result.timedOut,
        output: commandOutput(result),
        ...(sha ? { sha } : {})
      }
    },

    async verify(run) {
      const target = await resolveTarget(run)
      if (!run.rule.project || run.rule.project.provider !== 'github') {
        throw new Error('QA submission currently requires a GitHub project.')
      }
      projectRepo(run.rule.project)
      if (run.test?.sha) {
        const currentSha = await readHead(target)
        if (!currentSha || currentSha !== run.test.sha.toLowerCase()) {
          throw new Error('Workspace changed after self-test. Run the self-test again.')
        }
      }
    },

    async submit(run) {
      const project = run.rule.project
      if (!project || project.provider !== 'github') {
        return undefined
      }
      const repo = projectRepo(project)
      const marker = effects.marker(run)
      const title = `QA: ${run.title.trim() || run.id}`.slice(0, 240)
      const body = [
        'Mio QA 自测通过',
        '',
        `运行: ${run.id}`,
        '',
        '自测输出:',
        '```text',
        run.test?.output ?? '',
        '```',
        '',
        marker
      ].join('\n')
      return withGitHubOperationSlot(async () => {
        const { stdout } = await gh(['api', '-X', 'POST', `repos/${repo}/issues`, '--input', '-'], {
          host: project.host,
          stdin: JSON.stringify({ title, body }),
          idempotent: false
        })
        const data = JSON.parse(stdout) as {
          number?: unknown
          html_url?: unknown
          url?: unknown
        }
        if (typeof data.number !== 'number' || !Number.isSafeInteger(data.number)) {
          throw new Error('GitHub returned an invalid QA issue.')
        }
        const url = typeof data.html_url === 'string' ? data.html_url : String(data.url ?? '')
        return { number: data.number, url } satisfies QaTicket
      })
    },

    async inspect(run, number) {
      const project = run.rule.project
      if (!project || project.provider !== 'github') {
        throw new Error('QA issue is not a GitHub project.')
      }
      const repo = projectRepo(project)
      return withGitHubOperationSlot(async () => {
        const issueResponse = await gh(['api', `repos/${repo}/issues/${number}`], {
          host: project.host,
          idempotent: true
        })
        const commentsResponse = await gh(
          ['api', '--paginate', '--slurp', `repos/${repo}/issues/${number}/comments?per_page=100`],
          { host: project.host, idempotent: true }
        )
        const issue = JSON.parse(issueResponse.stdout) as {
          html_url?: unknown
          state?: unknown
        }
        const commentPages = JSON.parse(commentsResponse.stdout) as {
          id?: unknown
          body?: unknown
          html_url?: unknown
          user?: { login?: unknown; type?: unknown }
        }[][]
        const comments = commentPages.flat()
        const feedback: QaFeedback[] = comments
          .filter(
            (comment) =>
              typeof comment.id === 'number' &&
              typeof comment.body === 'string' &&
              typeof comment.user?.login === 'string' &&
              comment.user.type !== 'Bot'
          )
          .map((comment) => ({
            id: `github:${String(comment.id)}`,
            author: String(comment.user!.login),
            body: String(comment.body).trim().slice(0, 8000),
            ...(typeof comment.html_url === 'string' ? { url: comment.html_url } : {})
          }))
        const ticket: QaTicket = {
          number,
          url: typeof issue.html_url === 'string' ? issue.html_url : ''
        }
        return { ticket, feedback, closed: issue.state === 'closed' }
      })
    },

    async summarize(feedback) {
      return Array.from(new Set(feedback.map((note) => note.body.trim()).filter(Boolean)))
        .map((body) => `• ${body}`)
        .join('\n')
    },

    marker(run) {
      return `<!-- orca-qa:${run.id}:${runMarkerSha(run)} -->`
    }
  }
  return effects
}
