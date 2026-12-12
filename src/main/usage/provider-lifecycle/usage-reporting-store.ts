import type {
  UsageProviderStoreState,
  UsageReportBreakdownKind,
  UsageReportScope,
  UsageReportRange,
  UsageReportSnapshot,
  UsageReportViews
} from './usage-provider-store-contract'
import { UsageProviderStoreLifecycle } from './usage-provider-store-lifecycle'

export abstract class UsageReportingStore<
  SourceKey extends string,
  State extends UsageProviderStoreState<SourceKey>,
  DataPresenceKey extends string,
  Views extends UsageReportViews
> extends UsageProviderStoreLifecycle<SourceKey, State, DataPresenceKey, Views> {
  getSnapshot(
    scope: UsageReportScope,
    range: UsageReportRange,
    recentSessionLimit = 10
  ): UsageReportSnapshot<DataPresenceKey, Views> {
    return {
      scanState: this.getScanState(),
      summary: this.config.report.summary(this.state, scope, range),
      daily: this.config.report.daily(this.state, scope, range),
      modelBreakdown: this.config.report.breakdown(this.state, scope, range, 'model'),
      projectBreakdown: this.config.report.breakdown(this.state, scope, range, 'project'),
      recentSessions: this.config.report.recentSessions(
        this.state,
        scope,
        range,
        recentSessionLimit
      )
    }
  }

  async getSummary(scope: UsageReportScope, range: UsageReportRange): Promise<Views['summary']> {
    await this.refresh(false)
    return this.config.report.summary(this.state, scope, range)
  }

  async getDaily(scope: UsageReportScope, range: UsageReportRange): Promise<Views['daily']> {
    await this.refresh(false)
    return this.config.report.daily(this.state, scope, range)
  }

  async getBreakdown(
    scope: UsageReportScope,
    range: UsageReportRange,
    kind: UsageReportBreakdownKind
  ): Promise<Views['modelBreakdown']> {
    await this.refresh(false)
    return this.config.report.breakdown(this.state, scope, range, kind)
  }

  async getRecentSessions(
    scope: UsageReportScope,
    range: UsageReportRange,
    limit = this.config.report.recentQueryLimit ?? 10
  ): Promise<Views['recentSessions']> {
    await this.refresh(false)
    return this.config.report.recentSessions(this.state, scope, range, limit)
  }
}
