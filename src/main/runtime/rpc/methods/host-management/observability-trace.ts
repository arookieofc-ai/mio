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
import { defineMethod } from '../../core'

export const OBSERVABILITY_TRACE_METHODS = [
  defineMethod({
    name: 'trace.show',
    permission: 'workspace',
    params: TraceShowParams,
    handler: async (params) =>
      showObservabilityTrace({
        query: params.query,
        workdir: params.workdir,
        defaultRepoSlug: params.repo
      })
  }),
  defineMethod({
    name: 'trace.logs',
    permission: 'workspace',
    params: TraceLogsParams,
    handler: async (params) =>
      listObservabilityTraceLogs({
        query: params.query,
        kind: params.kind,
        limit: params.limit,
        beforeId: params.beforeId,
        workdir: params.workdir,
        defaultRepoSlug: params.repo
      })
  }),
  defineMethod({
    name: 'trace.list',
    permission: 'workspace',
    params: TraceListParams,
    handler: async (params) => ({
      traces: await listRecentObservabilityTraces(params?.limit)
    })
  })
]
