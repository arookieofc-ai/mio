import { expect, it } from 'vitest'
import { COPILOT_LAUNCH_SPEC } from '../../copilot/copilot-acp-launch-spec'
import type { SessionConfigOption } from '../generated/acp-protocol.generated'
import {
  readSessionModels,
  type AcpModelCatalogSessionConnection
} from './acp-listing-session-models'

function copilotOptions(model: string): SessionConfigOption[] {
  const efforts = model === 'selected' ? ['low', 'high'] : ['medium']
  return [
    {
      id: 'model',
      category: 'model',
      name: 'Model',
      type: 'select',
      currentValue: model,
      options: ['auto', 'auto', 'selected', 'other'].map((value) => ({ value, name: value }))
    },
    {
      id: 'reasoning_effort',
      category: 'thought_level',
      name: 'Effort',
      type: 'select',
      currentValue: efforts[0],
      options: efforts.map((value) => ({ value, name: value }))
    }
  ]
}

it('learns Copilot effort choices only for the running and requested models', async () => {
  const listing = COPILOT_LAUNCH_SPEC.modelDiscovery
  if (listing.kind !== 'session') {
    throw new Error('Copilot needs a listing session')
  }
  const connection: AcpModelCatalogSessionConnection = {
    initialize: async () => ({ protocolVersion: 1, agentCapabilities: {} }),
    start: async () => ({
      kind: 'new',
      sessionId: 'listing',
      response: { sessionId: 'listing', configOptions: copilotOptions('auto') }
    }),
    setConfigOption: async (_id, value) => ({ configOptions: copilotOptions(value) }),
    deleteSession: async () => ({}),
    close: async () => undefined
  }
  const list = (selected?: string[]) =>
    readSessionModels(COPILOT_LAUNCH_SPEC, listing, connection, '/repo', undefined, selected)
  const initial = await list()
  expect(initial.attemptedModels).toEqual([])
  expect(initial.models.map(({ id }) => id)).toEqual(['auto', 'selected', 'other'])
  expect(initial.models[1].effortsKnown).toBe(false)

  const result = await list(['selected'])
  expect(result.attemptedModels).toEqual(['selected'])
  expect(result.models.map((model) => model.efforts.map((effort) => effort.value))).toEqual([
    ['medium'],
    ['low', 'high'],
    []
  ])
  expect(result.models[2].effortsKnown).toBe(false)
})
