import { workspaceMethod } from '../method-by-permission'

export const STATS_METHODS = [
  workspaceMethod('stats.summary', null, async (_params, { runtime }) => {
    return runtime.getStatsSummary() ?? {}
  })
]
