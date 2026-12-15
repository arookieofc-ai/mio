import type {
  TraceListItem,
  TraceLogsResult,
  TraceSnapshot
} from '../../shared/observability/trace-records'

function formatTimestamp(ms: number): string {
  return new Date(ms).toISOString()
}

export function formatTraceSnapshot(snapshot: TraceSnapshot | null): string {
  if (!snapshot) {
    return 'No observability trace found for that query.'
  }
  const { trace, resolution, pullRequests, sessions, decisions, testRuns, reviews, holds } =
    snapshot
  const lines: string[] = [
    `Trace: ${trace.traceKey}${trace.title ? ` - ${trace.title}` : ''}`,
    `Resolved via: ${resolution.resolvedVia}${resolution.matchedPrKey ? ` (${resolution.matchedPrKey})` : ''}${resolution.matchedCommitSha ? ` [${resolution.matchedCommitSha.slice(0, 10)}]` : ''}`
  ]
  if (trace.branch || trace.worktreePath) {
    lines.push(
      `Workspace: ${[trace.branch && `branch=${trace.branch}`, trace.worktreePath].filter(Boolean).join(' | ')}`
    )
  }
  lines.push(`Updated: ${formatTimestamp(trace.updatedAt)} | Total events: ${snapshot.totalEvents}`)

  if (pullRequests.length > 0) {
    lines.push('', `Pull Requests (${pullRequests.length}):`)
    for (const pr of pullRequests) {
      const shaParts = [
        pr.headSha && `head=${pr.headSha.slice(0, 8)}`,
        pr.mergeCommitSha && `merge=${pr.mergeCommitSha.slice(0, 8)}`
      ].filter(Boolean)
      lines.push(
        `  - ${pr.prKey}${pr.state ? ` [${pr.state}]` : ''}${shaParts.length ? ` (${shaParts.join(', ')})` : ''}${pr.url ? ` ${pr.url}` : ''}`
      )
    }
  }

  if (sessions.length > 0) {
    lines.push('', `Agent Sessions (${sessions.length}):`)
    for (const session of sessions) {
      const who = [session.agent, session.model].filter(Boolean).join('/') || 'unknown'
      lines.push(`  - ${session.sessionId} (${who}) ${formatTimestamp(session.firstSeenAt)}`)
    }
  }

  if (decisions.length > 0) {
    lines.push('', `Decisions / Intent (${decisions.length}):`)
    for (const item of decisions) {
      const actor = [item.agent, item.model].filter(Boolean).join('/')
      lines.push(`  - [${item.source}] ${item.decision}${actor ? ` (by ${actor})` : ''}`)
      if (item.why) {
        lines.push(`      Why: ${item.why}`)
      }
      if (item.paths.length > 0) {
        lines.push(`      Paths: ${item.paths.slice(0, 5).join(', ')}`)
      }
    }
  }

  if (testRuns.length > 0) {
    lines.push('', `Test & Command Runs (${testRuns.length}):`)
    for (const run of testRuns) {
      const status = run.passed ? 'PASS' : run.timedOut ? 'TIMEOUT' : 'FAIL'
      const duration = run.durationMs !== null ? `${run.durationMs}ms` : '-'
      const round = run.round !== null ? ` r${run.round}` : ''
      lines.push(`  - [${status}${round}] (${duration}) ${run.command}`)
      if (!run.passed && run.errorSummary) {
        lines.push(`      Error: ${run.errorSummary}`)
      }
      if (run.failedCases.length > 0) {
        lines.push(`      Failed cases: ${run.failedCases.slice(0, 5).join('; ')}`)
      }
    }
  }

  if (reviews.length > 0) {
    lines.push('', `Code Reviews (${reviews.length}):`)
    for (const review of reviews) {
      const reviewer = [review.reviewerEngine, review.reviewerModel].filter(Boolean).join('/')
      const author = [review.authorAgent, review.authorModel].filter(Boolean).join('/')
      lines.push(
        `  - ${review.verdict} (${review.findingCount} findings${review.riskLevel ? `, risk=${review.riskLevel}` : ''})${reviewer ? ` reviewer=${reviewer}` : ''}${author ? ` author=${author}` : ''}`
      )
      if (review.categories.length > 0) {
        lines.push(`      Categories: ${review.categories.join(', ')}`)
      }
    }
  }

  if (holds.length > 0) {
    lines.push('', `Alignment Holds (${holds.length}):`)
    for (const hold of holds) {
      lines.push(`  - [${hold.kind}] ${hold.question}${hold.answer ? ` => ${hold.answer}` : ''}`)
    }
  }

  return lines.join('\n')
}

export function formatTraceLogs(result: TraceLogsResult | null): string {
  if (!result) {
    return 'No observability trace found for that query.'
  }
  if (result.events.length === 0) {
    return `Trace ${result.traceKey} has no matching events.`
  }
  const lines = [`Trace logs: ${result.traceKey} (${result.events.length} shown)`]
  for (const event of result.events) {
    const actor = [event.agent, event.model].filter(Boolean).join('/')
    const meta = [
      actor && `actor=${actor}`,
      event.sessionId && `session=${event.sessionId}`,
      event.prKey && `pr=${event.prKey}`,
      event.runId && `run=${event.runId}`
    ].filter(Boolean)
    lines.push(
      `  #${event.id} ${formatTimestamp(event.at)} [${event.kind}] ${event.summary}${meta.length ? ` (${meta.join(' ')})` : ''}`
    )
  }
  if (result.nextBeforeId !== null) {
    lines.push(`More events available: pass --before ${result.nextBeforeId}`)
  }
  return lines.join('\n')
}

export function formatTraceList(result: { traces: TraceListItem[] }): string {
  if (result.traces.length === 0) {
    return 'No observability traces recorded yet.'
  }
  const lines = [`Recent traces (${result.traces.length}):`]
  for (const item of result.traces) {
    lines.push(
      `  - ${item.traceKey} | prs=${item.prCount} events=${item.eventCount} | ${formatTimestamp(item.updatedAt)}${item.title ? ` | ${item.title}` : ''}`
    )
  }
  return lines.join('\n')
}
