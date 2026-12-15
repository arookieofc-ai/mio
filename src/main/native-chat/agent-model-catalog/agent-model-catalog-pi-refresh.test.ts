import { expect, it } from 'vitest'
import type { AgentSessionModelOption } from '../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { EXPIRING_AGENT_MODEL_LISTING_TTL_MS } from '../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import { AgentModelCatalogStore } from './agent-model-catalog-store'

const model = (id: string): AgentSessionModelOption => ({
  id,
  label: id,
  isDefault: false,
  efforts: []
})

it('expires a Pi listing on its clock and keeps a live model when discovery comes back short', () => {
  let now = 1_000
  const store = new AgentModelCatalogStore({ now: () => now })
  store.recordSuccess(
    'pi-fp',
    'pi',
    {
      models: [model('openai/gpt-6.2-astra'), model('openai/gpt-6.3-astra')],
      origin: 'live-session'
    },
    'live'
  )
  now += 1
  store.recordSuccess(
    'pi-fp',
    'pi',
    { models: [model('openai/gpt-6.2-astra')], origin: 'probe', complete: true },
    'discovery'
  )
  expect(store.get('pi-fp')?.models.map(({ id }) => id)).toEqual([
    'openai/gpt-6.2-astra',
    'openai/gpt-6.3-astra'
  ])

  now += EXPIRING_AGENT_MODEL_LISTING_TTL_MS - 1
  expect(store.shouldRefresh('pi-fp')).toBe(false)
  now += 1
  expect(store.shouldRefresh('pi-fp')).toBe(true)
})
