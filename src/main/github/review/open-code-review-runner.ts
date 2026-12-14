import { runProcess } from '@mio/process-host'
import { delimiter, isAbsolute } from 'node:path'
import { errorMessage } from '../../../shared/errors/error-message'
import { normalizePathEntry } from '../../../shared/shell/command-resolution/node-cli-command-resolution'
import { resolveCliCommandAsync } from '../../../shared/shell/command-resolution/node-cli-command-async-resolution'
import type { CodeReviewSummary } from '../../../shared/code-review/builtin-review-types'
import { runBuiltinCodeReview } from '../../code-review/builtin-code-review-runner'
import { readOpenCodeReview, type ReviewConclusion } from './open-code-review-report'
export type { OpenCodeReviewVerdict } from './open-code-review-report'

export type OpenCodeReviewMode = 'delegate' | 'native'
export type CodeReviewEnginePreference = 'auto' | 'builtin' | 'ocr'

export type OpenCodeReviewRequest = {
  workdir: string
  mode?: OpenCodeReviewMode
  engine?: CodeReviewEnginePreference
  authorAgent?: string
  authorModel?: string
  /** Accept runs before commit. Set a base only for a committed range review. */
  base?: string
  timeoutMs?: number
  signal?: AbortSignal
}

export type OpenCodeReviewResult = ReviewConclusion & {
  args: readonly string[]
  summary?: CodeReviewSummary
}

export async function runOpenCodeReview(
  request: OpenCodeReviewRequest
): Promise<OpenCodeReviewResult> {
  if (request.mode === 'delegate') {
    return {
      verdict: 'inconclusive',
      report: 'OCR delegate prepares input for a host agent. Select native review to run Accept.',
      args: []
    }
  }
  const engine = request.engine ?? 'auto'
  if (engine !== 'ocr') {
    const builtin = await runBuiltinCodeReview({
      workdir: request.workdir,
      base: request.base,
      authorAgent: request.authorAgent,
      authorModel: request.authorModel,
      timeoutMs: request.timeoutMs,
      signal: request.signal
    })
    if (engine === 'builtin' || builtin.verdict !== 'inconclusive') {
      return builtin
    }
    // In auto mode, fall back to an installed external `ocr` CLI only if built-in review was inconclusive.
    const external = await runExternalOcrCli(request)
    return external.verdict === 'inconclusive' ? builtin : external
  }
  return runExternalOcrCli(request)
}

async function runExternalOcrCli(request: OpenCodeReviewRequest): Promise<OpenCodeReviewResult> {
  const args = ['review', '--format', 'json', '--audience', 'agent']
  const base = request.base?.trim() || undefined
  if (base) {
    args.push('--from', base)
  }
  const pathEnv = (process.env.PATH ?? '')
    .split(delimiter)
    .map((entry) => normalizePathEntry(process.platform, entry.trim()))
    .filter(isAbsolute)
    .join(delimiter)
  const program = await resolveCliCommandAsync('ocr', { pathEnv })
  if (!isAbsolute(program)) {
    return {
      verdict: 'inconclusive',
      report:
        'Install Alibaba OpenCodeReview on the workspace host and configure its model provider.',
      args
    }
  }
  try {
    const result = await runProcess({
      program,
      args,
      cwd: request.workdir,
      signal: request.signal,
      timeoutMs: request.timeoutMs ?? 300_000
    })
    request.signal?.throwIfAborted()
    return { ...readOpenCodeReview(result, base), args }
  } catch (error) {
    request.signal?.throwIfAborted()
    return { verdict: 'inconclusive', report: `Could not run OCR: ${errorMessage(error)}`, args }
  }
}
