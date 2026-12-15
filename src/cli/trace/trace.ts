import {
  isTraceEventKind,
  type TraceEventKind,
  type TraceListItem,
  type TraceLogsResult,
  type TraceSnapshot
} from '../../shared/observability/trace-records'
import { getOptionalPositiveIntegerFlag, getOptionalStringFlag } from '../arguments/flags'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { formatTraceList, formatTraceLogs, formatTraceSnapshot } from './trace-format'

function resolveQueryFlag(flags: HandlerContext['flags']): string {
  const value = getOptionalStringFlag(flags, 'query')?.trim()
  if (!value) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Provide an issue key, PR number/URL, or commit SHA (e.g. "gh:owner/repo#123", "pr:332", or a commit SHA).'
    )
  }
  return value
}

function resolveKindFlag(flags: HandlerContext['flags']): TraceEventKind | undefined {
  const raw = getOptionalStringFlag(flags, 'kind')?.trim()
  if (!raw) {
    return undefined
  }
  if (!isTraceEventKind(raw)) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Unknown trace event kind "${raw}". Valid kinds: session.linked, command.run, test.run, decision.recorded, review.completed, hold.opened, hold.resolved, pr.linked.`
    )
  }
  return raw
}

export const TRACE_HANDLERS: Record<string, CommandHandler> = {
  'trace show': async ({ client, flags, cwd, json }) => {
    const query = resolveQueryFlag(flags)
    const repo = getOptionalStringFlag(flags, 'repo')
    const workdir = getOptionalStringFlag(flags, 'workdir') ?? (client.isRemote ? undefined : cwd)
    const result = await client.call<TraceSnapshot | null>('trace.show', {
      query,
      ...(workdir ? { workdir } : {}),
      ...(repo ? { repo } : {})
    })
    printResult(result, json, formatTraceSnapshot)
  },
  'trace logs': async ({ client, flags, cwd, json }) => {
    const query = resolveQueryFlag(flags)
    const kind = resolveKindFlag(flags)
    const limit = getOptionalPositiveIntegerFlag(flags, 'limit')
    const beforeId = getOptionalPositiveIntegerFlag(flags, 'before')
    const repo = getOptionalStringFlag(flags, 'repo')
    const workdir = getOptionalStringFlag(flags, 'workdir') ?? (client.isRemote ? undefined : cwd)
    const result = await client.call<TraceLogsResult | null>('trace.logs', {
      query,
      ...(kind ? { kind } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(beforeId !== undefined ? { beforeId } : {}),
      ...(workdir ? { workdir } : {}),
      ...(repo ? { repo } : {})
    })
    printResult(result, json, formatTraceLogs)
  },
  'trace list': async ({ client, flags, json }) => {
    const limit = getOptionalPositiveIntegerFlag(flags, 'limit')
    const result = await client.call<{ traces: TraceListItem[] }>(
      'trace.list',
      limit !== undefined ? { limit } : undefined
    )
    printResult(result, json, formatTraceList)
  }
}
