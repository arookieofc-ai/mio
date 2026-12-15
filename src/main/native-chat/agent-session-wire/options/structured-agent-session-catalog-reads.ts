import type { StructuredAgentSessionLiveOptions } from './structured-agent-session-option-models'
import type { AgentSessionOptionsResult } from '../../../../shared/agent-session/options/protocol/agent-session-options-result'
import type { AgentModelCatalogReadParams } from '../../agent-model-catalog/agent-model-catalog-service-contract'
import { withinAgentModelCatalogRead } from '../../agent-model-catalog/agent-model-catalog-operation'
import {
  resolveAgentModelCatalogReadRecords,
  type AgentModelCatalogReadRecords
} from '../../agent-model-catalog/agent-model-catalog-running-account'
import type { AgentSessionModelCatalogResult } from '../../../../shared/agent-session/agent-session-wire'
import type {
  StructuredAgentSessionHostDeps,
  StructuredAgentSessionHostSession
} from '../host/structured-agent-session-host-types'

/** The caller already owns the conversation; every projection of this invocation shares this scope. */
export function structuredAgentSessionCatalogScopeOwned(
  deps: StructuredAgentSessionHostDeps,
  params: AgentModelCatalogReadParams,
  session: StructuredAgentSessionHostSession | undefined
) {
  return resolveAgentModelCatalogReadRecords(
    {
      getConversation: (id) => deps.store.getConversation(id) ?? undefined,
      getRecord: (id) => deps.store.getRecord(id) ?? undefined,
      drivesRecord: () => true,
      liveAccountHome: () => session?.child?.accountHome,
      launchAccountHome: async (record) => (await deps.launchAccountHome?.(record)) ?? null
    },
    params
  )
}

/** Named external reads acquire once, after capture and before nonacquiring preparation. */
export function createStructuredAgentSessionCatalogReads(
  context: () => {
    deps: StructuredAgentSessionHostDeps
    serialize: <T>(id: string, task: () => Promise<T>) => Promise<T>
    scopeOwned: (
      params: AgentModelCatalogReadParams
    ) => ReturnType<typeof structuredAgentSessionCatalogScopeOwned>
  }
) {
  return async (params: AgentModelCatalogReadParams): Promise<AgentSessionModelCatalogResult> => {
    const { deps, serialize, scopeOwned } = context()
    const catalog = deps.modelCatalog
    if (!catalog) {
      return { origin: 'unknown' }
    }
    const operation = catalog.captureRead(params)
    const id = params.sessionId
    const records =
      id === undefined
        ? undefined
        : await withinAgentModelCatalogRead(operation, () =>
            serialize(id, () =>
              operation.current() ? scopeOwned({ ...params, operation }) : Promise.resolve(null)
            ).catch(() => null)
          )
    if (
      !operation.current() ||
      records === null ||
      (params.sessionId !== undefined && records === undefined)
    ) {
      return { origin: 'unknown' }
    }
    const request = { ...params, records, operation, deadline: operation.deadline }
    if (!params.savedOnly && !params.waitForListing) {
      void catalog.demand(request)
    }
    return catalog.read(request)
  }
}

/** A refused model can outlive the account's listing. Share one bounded probe across readers. */
export async function relistAfterModelRefusal(
  catalog: StructuredAgentSessionHostDeps['modelCatalog'],
  records: AgentModelCatalogReadRecords | null,
  refusal: NonNullable<StructuredAgentSessionLiveOptions['modelRefusal']>,
  live: AgentSessionOptionsResult
) {
  if (catalog && records?.record && !records.savedOnly) {
    refusal.refresh ??= catalog
      .read({
        agent: records.record.provider,
        sessionId: records.record.sessionId,
        records,
        inSessionWorkspace: true,
        relist: true,
        waitForListing: true
      })
      .then((result) =>
        result.origin === 'probe' && !result.unavailable && !result.listingInProgress
          ? result.models.filter((row) => row.id !== refusal.id)
          : undefined
      )
      .catch(() => undefined)
  }
  const refreshed = await refusal.refresh
  const models = refreshed?.length ? refreshed : live.models.filter((row) => row.id !== refusal.id)
  return { ...live, models, unavailableModel: refusal.id }
}
