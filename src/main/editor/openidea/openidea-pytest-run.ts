import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, delimiter, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { z } from 'zod'
import { lazyZodObject } from '../../../shared/schema/lazy-zod-schema'
import { readNodeFileWithinLimit } from '../../../shared/file-content/node-bounded-file-reader'
import type { ProjectTestCase } from '../../../shared/rpc-contract/editor/openidea-run'
import { canonicalProjectPath } from './openidea-project-path'
import { PYTEST_REPORTER } from './openidea-pytest-reporter'
import type { RunConfig } from './openidea-run-configs'

const Report = lazyZodObject(() => ({
  root: z.string().min(1).max(32768),
  complete: z.boolean(),
  exitCode: z.number().int(),
  cases: z
    .array(
      z.object({
        nodeId: z.string().min(1).max(8192),
        location: z.string().max(32768),
        line: z.number().int().positive().nullable(),
        status: z.enum(['passed', 'failed', 'skipped']),
        durationMs: z.number().nonnegative(),
        detail: z.string().max(16384)
      })
    )
    .max(4000)
}))

export type PytestTestSource = { path: string; line: number }
export type PytestFailureSelection = { cwd: string; selectors: string[] }
type PytestResults = {
  tests: ProjectTestCase[]
  sources: (PytestTestSource | null)[]
  failures: PytestFailureSelection | null
}

export function isDetectedPytest(config: RunConfig): boolean {
  return (
    config.isTest &&
    config.kind === 'pytest' &&
    config.detected === true &&
    typeof config.command === 'string' &&
    /^pytest(?:\.exe)?$/iu.test(basename(config.command))
  )
}

export async function configurePytestFailureRun(
  config: RunConfig,
  root: string,
  selection: PytestFailureSelection,
  id: string
): Promise<RunConfig> {
  const cwd = await canonicalProjectPath(root, config.cwd ?? '.', true)
  if (!isDetectedPytest(config) || config.args.length || relative(selection.cwd, cwd)) {
    throw new Error('The pytest configuration changed. Run the suite again.')
  }
  for (const selector of selection.selectors) {
    const path = selector.slice(0, selector.indexOf('::'))
    const file = await canonicalProjectPath(root, resolve(cwd, path))
    if (relative(cwd, file).split(sep).join('/') !== path.slice(2)) {
      throw new Error('A selected pytest file changed location. Run the suite again.')
    }
  }
  return { ...config, id, cwd, args: ['--', ...selection.selectors] }
}

export async function instrumentPytestRun(config: RunConfig, root: string) {
  if (!isDetectedPytest(config)) {
    return null
  }
  const cwd = await canonicalProjectPath(root, config.cwd ?? '.', true)
  const directory = await mkdtemp(join(tmpdir(), 'mio-pytest-'))
  const module = `_mio_pytest_${basename(directory).replace(/[^a-zA-Z\d]/gu, '_')}`
  const reportFile = join(directory, 'cases.json')
  const env = config.env
  const inherited = env?.PYTHONPATH ?? process.env.PYTHONPATH
  const dispose = () => rm(directory, { recursive: true, force: true }).catch(() => {})
  try {
    await writeFile(join(directory, `${module}.py`), PYTEST_REPORTER, 'utf8')
  } catch (error) {
    await dispose()
    throw error
  }
  return {
    config: {
      ...config,
      args: ['-p', module, ...config.args],
      env: {
        ...env,
        PYTHONPATH: inherited ? `${directory}${delimiter}${inherited}` : directory,
        MIO_PYTEST_REPORT_FILE: reportFile
      }
    },
    async read(exitCode: number | null): Promise<PytestResults> {
      const { buffer } = await readNodeFileWithinLimit(reportFile, 16 * 1024 * 1024, {
        regularFileOnly: true
      })
      const report = Report.parse(JSON.parse(buffer.toString('utf8')))
      if (!isAbsolute(report.root)) {
        throw new Error('Invalid pytest report root')
      }
      const tests: ProjectTestCase[] = []
      const sources: PytestResults['sources'] = []
      const failedIds: string[] = []
      for (const item of report.cases) {
        const [file, ...names] = item.nodeId.split('::')
        const source =
          item.location && item.line
            ? { path: resolve(report.root, item.location), line: item.line }
            : null
        tests.push({
          index: tests.length,
          className: file.slice(0, 512),
          name: (names.join('::') || file).slice(0, 512),
          status: item.status,
          durationMs: item.durationMs,
          detail: item.detail.slice(0, 8192),
          ...(source && { hasSource: true })
        })
        sources.push(source)
        if (item.status === 'failed') {
          failedIds.push(item.nodeId)
        }
      }
      const selectors =
        report.complete && exitCode === 1 && report.exitCode === exitCode
          ? await failureSelectors(root, cwd, report.root, failedIds)
          : null
      return { tests, sources, failures: selectors ? { cwd, selectors } : null }
    },
    dispose
  }
}

async function failureSelectors(
  root: string,
  cwd: string,
  reportRoot: string,
  failedIds: readonly string[]
): Promise<string[] | null> {
  if (!failedIds.length || failedIds.length > 100) {
    return null
  }
  const files = new Map<string, string>()
  const selectors: string[] = []
  let totalLength = 0
  for (const id of failedIds) {
    const split = id.indexOf('::')
    const file = id.slice(0, split)
    if (split <= 0 || !file.endsWith('.py') || /[\r\n]/u.test(id) || id.includes('\0')) {
      return null
    }
    let path = files.get(file)
    if (!path) {
      const canonical = await canonicalProjectPath(root, resolve(reportRoot, file)).catch(
        () => null
      )
      if (!canonical) {
        return null
      }
      path = relative(cwd, canonical).split(sep).join('/')
      if (!path || isAbsolute(path) || path === '..' || path.startsWith('../')) {
        return null
      }
      files.set(file, path)
    }
    const selector = `./${path}${id.slice(split)}`
    totalLength += selector.length
    if (totalLength > 12000) {
      return null
    }
    selectors.push(selector)
  }
  return selectors
}
