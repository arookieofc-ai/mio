import { workspaceMethod } from '../method-by-permission'
import { UsageCallParams } from '../../../../../shared/backend/backend-service-contract'
import { invokeHostUsageAnalytics } from '../../../../usage/host-usage-analytics'

// The host that holds the agent transcripts computes their usage; clients only read it.
export const USAGE_ANALYTICS_METHODS = [
  workspaceMethod('usage.call', UsageCallParams, async (params) => invokeHostUsageAnalytics(params))
]
