import { posix } from 'node:path'
import { parse } from 'yaml'
import * as z from 'zod'
import type { BugfixRisk, BugfixRiskFinding } from '../../../shared/automations/bugfix-risk'
import {
  isDocChangePath,
  isProtectedChangePath
} from '../../../shared/automations/change-risk-classification'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { gitExecFileAsync, gitExecFileAsyncBuffer } from '../../git/command-runner/git-exec-file'

const ADAPTER_PATH = 'pipeline.yaml'
const MAX_POLICY_BYTES = 64 * 1024
const NORMAL_MODES = new Set(['000000', '100644', '100755'])

const protectedPathsSchema = lazyZodSchema(() =>
  z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(300)
        .refine(
          (glob) =>
            glob.split('/').every((part) => part && part !== '.' && part !== '..') &&
            !glob.includes('\\') &&
            !glob.includes(':')
        )
    )
    .max(64)
)

async function configuredProtectedPaths(baseline: string, cwd: string, signal: AbortSignal) {
  const options = { cwd, signal, maxBuffer: MAX_POLICY_BYTES }
  const entry = (
    await gitExecFileAsync(['ls-tree', '--long', baseline, '--', ADAPTER_PATH], options)
  ).stdout
  if (!entry) {
    return []
  }
  const file = /^100(?:644|755) blob ([0-9a-f]+)\s+(\d+)\t/.exec(entry)
  if (!file || Number(file[2]) > MAX_POLICY_BYTES) {
    throw new Error('The baseline adapter is not a small regular file.')
  }
  const { stdout } = await gitExecFileAsync(['cat-file', 'blob', file[1]], options)
  const config = parse(stdout, { maxAliasCount: 0 })
  if (config == null) {
    return []
  }
  if (typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('The baseline adapter must be a YAML mapping.')
  }
  return protectedPathsSchema.optional().parse(config.protected_paths) ?? []
}

function classifyDiff(diff: string, protectedPaths: string[]): BugfixRisk {
  const entries = diff.split('\0')
  if (entries.pop() !== '' || entries.length % 2 !== 0) {
    throw new Error('Git returned an incomplete change list.')
  }
  const fileCount = entries.length / 2
  let docsOnly = fileCount > 0
  let reviewCount = 0
  const findings: BugfixRiskFinding[] = []
  for (let index = 0; index < entries.length; index += 2) {
    const header = /^:(\d{6}) (\d{6}) [0-9a-f]+ [0-9a-f]+ ([ADMT])$/.exec(entries[index])
    const path = entries[index + 1]
    if (!header || !path) {
      throw new Error('Git returned an unsupported change entry.')
    }
    const [, before, after, status] = header
    const changedType =
      !NORMAL_MODES.has(before) ||
      !NORMAL_MODES.has(after) ||
      status === 'T' ||
      (status === 'M' && before !== after)
    const protectedPath = isProtectedChangePath(path, (normalized) =>
      protectedPaths.some((glob) => posix.matchesGlob(normalized, glob))
    )
    if (changedType || protectedPath) {
      reviewCount++
      if (findings.length < 8) {
        findings.push({ path, reason: protectedPath ? 'protected-path' : 'git-entry' })
      }
    }
    docsOnly &&= after === '100644' && isDocChangePath(path)
  }
  return reviewCount > 0
    ? { level: 'L2', fileCount, reviewCount, findings }
    : { level: docsOnly ? 'L0' : 'L1', fileCount }
}

export async function assessBugfixRisk(
  cwd: string,
  baseline: string,
  head: string,
  signal: AbortSignal
): Promise<BugfixRisk> {
  let protectedPaths: string[]
  try {
    protectedPaths = await configuredProtectedPaths(baseline, cwd, signal)
  } catch {
    signal.throwIfAborted()
    return { level: 'unclassified', cause: 'policy' }
  }
  try {
    const { stdout } = await gitExecFileAsyncBuffer(
      [
        'diff',
        '--raw',
        '--no-renames',
        '--no-ext-diff',
        '--ignore-submodules=none',
        '-z',
        baseline,
        head,
        '--'
      ],
      { cwd, signal, maxBuffer: 4 * 1024 * 1024 }
    )
    return classifyDiff(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout),
      protectedPaths
    )
  } catch {
    signal.throwIfAborted()
    return { level: 'unclassified', cause: 'diff' }
  }
}
