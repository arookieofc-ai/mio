import {
  TraceListParams,
  TraceLogsParams,
  TraceShowParams
} from '../../../../../shared/rpc-contract/observability/trace-params'
import {
  listObservabilityTraceLogs,
  listRecentObservabilityTraces,
  showObservabilityTrace
} from '../../../../observability/trace-query-service'
import { workspaceMethod } from '../method-by-permission'

export const OBSERVABILITY_TRACE_METHODS = [
  workspaceMethod('trace.show', TraceShowParams, async (params) =>
    showObservabilityTrace({
      query: params.query,
      workdir: params.workdir,
      defaultRepoSlug: params.repo
    })
  ),
  workspaceMethod('trace.logs', TraceLogsParams, async (params) =>
    listObservabilityTraceLogs({
      query: params.query,
      kind: params.kind,
      limit: params.limit,
      beforeId: params.beforeId,
      workdir: params.workdir,
      defaultRepoSlug: params.repo
    })
  ),
  workspaceMethod('trace.list', TraceListParams, async (params) => ({
    traces: await listRecentObservabilityTraces(params?.limit)
  }))
]
