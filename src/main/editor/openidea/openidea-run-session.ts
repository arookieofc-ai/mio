import { importProjectCoverage } from './openidea-coverage-import'
import { canonicalProjectPath } from './openidea-project-path'
import { relative, resolve, sep } from 'node:path'
import { stripAnsiEscapeSequences } from '../../../shared/terminal/protocol/escape/ansi-escape-sequences'
import type {
  ProjectRunSnapshot,
  ProjectRunSummary,
  ProjectTestCase
} from '../../../shared/rpc-contract/editor/openidea-run'
import { acquireOpenIdeaProject } from './openidea-project'
import type { OpenIdeaProjectOwner } from './openidea-project-owner'
import { runTestSource } from './openidea-run-reports'
import type { RunConfig } from './openidea-run-configs'
import {
  resolveRunConfiguration,
  type FailedTestRun,
  type ProjectRunStart
} from './openidea-run-configuration'
import { OpenIdeaRunProcess, type RunOutput } from './openidea-run-process'
import { TaskProblems } from './openidea-task-problems'
import { runTaskGraph } from './openidea-run-task-graph'
import { readWorkspaceTasks, type TaskPlan } from './openidea-task-plan'
import { executeConfiguredRun, type RunTestSource } from './openidea-configured-run'
import { runProjectCoverage, type ProjectCoverage } from './openidea-project-coverage'
import { findGoTestDeclaration, findGoTestLogLocation } from './openidea-go-test-run'

export type RunOwner = OpenIdeaProjectOwner
type Project = Awaited<ReturnType<typeof acquireOpenIdeaProject>>
const OUTPUT_LIMIT = 64 * 1024

export class ProjectRun {
  name: string
  state: ProjectRunSummary['state'] = 'starting'
  readonly problems = new TaskProblems()
  private watcherReady = false
  get debugReady() {
    return this.state === 'running' && this.watcherReady
  }
  private output = ''
  private outputLength = 0
  private stopping = false
  private failedDependency = false
  private omitted = false
  private exitCode: number | null = null
  private error = ''
  coverage?: ProjectCoverage
  private coverageError?: string
  private tests: ProjectTestCase[] = []
  private sources: (RunTestSource | null)[] = []
  private failedTests: FailedTestRun | null = null
  private failures = 0
  private processes = new Set<OpenIdeaRunProcess>()
  private readonly sinceMs = Date.now()
  private cwd: string

  constructor(
    readonly owner: RunOwner,
    readonly start: ProjectRunStart,
    name?: string
  ) {
    this.name = name ?? start.configId
    this.cwd = owner.root
  }
  get revision() {
    return [
      this.state,
      this.outputLength,
      this.problems.items.size,
      this.debugReady,
      this.tests.length,
      this.error
    ]
      .join(':')
      .slice(0, 100)
  }
  summary(): ProjectRunSummary {
    return {
      handle: this.start.handle,
      name: this.name,
      ...(this.start.coverageImport && { importedCoverage: true }),
      state: this.state,
      startedAt: this.sinceMs
    }
  }
  snapshot(offset: number): ProjectRunSnapshot {
    return {
      ...this.summary(),
      revision: this.revision,
      output: this.output,
      outputEnd: this.outputLength,
      debugReady: this.debugReady,
      taskProblemCount: this.problems.count,
      omitted: this.omitted,
      exitCode: this.exitCode,
      error: this.error,
      offset,
      tests: this.tests.slice(offset, offset + 25),
      total: this.tests.length,
      failed: this.failures,
      canRerunFailed: this.failedTestPlan() !== null,
      coverage: this.coverage?.summary,
      coverageError: this.coverageError
    }
  }
  async source(binary: string, index: number) {
    const report = this.tests[index]
    if (!report) {
      return null
    }
    const direct = this.sources[index]
    if (direct?.kind === 'pytest') {
      const path = await canonicalProjectPath(this.owner.root, direct.path).catch(() => null)
      if (path) {
        return {
          relativePath: relative(this.owner.root, path).split(sep).join('/'),
          line: direct.line,
          column: 1
        }
      }
    }
    const held = await acquireOpenIdeaProject(binary, this.owner)
    try {
      const goCwd =
        direct?.kind === 'go'
          ? await canonicalProjectPath(this.owner.root, direct.cwd, true).catch(() => null)
          : null
      if (direct?.kind === 'go' && (!goCwd || relative(direct.cwd, goCwd))) {
        return null
      }
      const origin = goCwd
        ? await findGoTestLogLocation(this.owner.root, goCwd, report.detail)
        : null
      const location =
        origin ?? (await runTestSource(held.server, this.owner.root, goCwd ?? this.cwd, report))
      return (
        location ??
        (direct?.kind === 'go' && goCwd
          ? await findGoTestDeclaration(this.owner.root, goCwd, direct.name).catch(() => null)
          : null)
      )
    } finally {
      held.release()
    }
  }
  failedTestPlan(): FailedTestRun | null {
    return this.state === 'finished' ? this.failedTests : null
  }
  private append = (text: string) => {
    const plain = stripAnsiEscapeSequences(text)
    this.outputLength += plain.length
    this.output += plain
    if (this.output.length > OUTPUT_LIMIT) {
      this.omitted = true
      this.output = this.output.slice(-OUTPUT_LIMIT)
    }
  }
  private check = () => {
    if (this.stopping || this.failedDependency) {
      throw new Error('Task stopped')
    }
  }
  private async execute(held: Project, config: RunConfig, output: RunOutput = this.append) {
    this.check()
    const process = new OpenIdeaRunProcess(held.server)
    this.processes.add(process)
    try {
      return await process.start(config, output, () => {
        if (!this.stopping) {
          this.state = 'running'
        }
      })
    } finally {
      this.processes.delete(process)
    }
  }
  private runTasks(held: Project, plan: TaskPlan, debug: boolean) {
    this.problems.begin([...plan.steps.values()].some((step) => step.matchers?.length))
    return runTaskGraph(plan, debug, this.problems, {
      execute: (config, output) => this.execute(held, config, output),
      append: this.append,
      check: this.check,
      exit: (code) => {
        this.exitCode = code
      },
      ready: () => {
        this.watcherReady = true
      },
      stop: async () => {
        this.failedDependency = true
        await Promise.allSettled([...this.processes].map((child) => child.stop()))
      }
    })
  }
  private async executeConfiguration(held: Project) {
    const plan = await resolveRunConfiguration(held.server, this.owner.root, this.start)
    const [{ config }] = plan.steps
    this.name = config.name
    this.cwd = resolve(this.owner.root, config.cwd ?? '.')
    const result = await executeConfiguredRun(plan, {
      server: held.server,
      root: this.owner.root,
      sinceMs: this.sinceMs,
      execute: async (item, output) => {
        if (!this.start.withCoverage) {
          return this.execute(held, item, output)
        }
        const report = await runProjectCoverage(
          held.server,
          item,
          { root: this.owner.root, startedAt: this.sinceMs },
          (launch) => this.execute(held, launch, output),
          () => {
            if (this.stopping) {
              return false
            }
            this.state = 'collecting'
            return true
          }
        )
        this.coverage = report.coverage
        this.coverageError = report.error
        return report.exit
      },
      append: this.append,
      collecting: () => {
        this.state = 'collecting'
      }
    })
    this.exitCode = result.code
    this.tests = result.tests
    this.sources = result.sources
    this.failedTests = result.failures ?? null
    this.failures = this.tests.filter((test) => test.status === 'failed').length
  }

  async launch(binary: string, prepared?: TaskPlan) {
    const debug = Boolean(prepared)
    let held: Project | undefined
    try {
      held = await acquireOpenIdeaProject(binary, this.owner)
      this.check()
      if (this.start.coverageImport) {
        this.state = 'collecting'
        this.coverage = await importProjectCoverage(
          held.server,
          this.owner.root,
          this.start.coverageImport
        )
      } else if (prepared || this.start.configId.startsWith('vscode-task:')) {
        if (!prepared) {
          const trust = await held.server.invoke<{ trusted: boolean }>('project_trust_status', {
            path: this.owner.root
          })
          if (!trust.trusted) {
            throw new Error('Trust this workspace to run tasks')
          }
          const tasks = await readWorkspaceTasks(this.owner.root)
          const label = this.start.configId.slice('vscode-task:'.length)
          if (tasks.summary(label).revision !== this.start.revision) {
            throw new Error('Task configuration changed. Refresh the configuration list.')
          }
          this.name = label
          const file = this.start.activeFile
            ? await canonicalProjectPath(this.owner.root, this.start.activeFile)
            : undefined
          prepared = await tasks.plan(label, file)
        }
        await this.runTasks(held, prepared, debug)
      } else {
        await this.executeConfiguration(held)
      }
      this.state = this.stopping ? 'stopped' : 'finished'
    } catch (error) {
      this.state = this.stopping ? 'stopped' : 'error'
      if (!this.stopping) {
        this.error = error instanceof Error ? error.message : String(error)
      }
    } finally {
      held?.release()
    }
  }
  fail(message: string) {
    this.state = 'error'
    this.error = message
  }
  async stop() {
    if (!['starting', 'running', 'stopping'].includes(this.state)) {
      return
    }
    const previous = this.state
    this.stopping = true
    this.state = 'stopping'
    try {
      await Promise.all([...this.processes].map((child) => child.stop()))
    } catch (error) {
      if (this.state === 'stopping') {
        this.stopping = false
        this.state = previous
        this.error = error instanceof Error ? error.message : String(error)
      }
      throw error
    }
  }
}
