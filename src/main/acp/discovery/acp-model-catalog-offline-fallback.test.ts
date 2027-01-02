import { expect, it } from 'vitest'
import { EXPIRING_AGENT_MODEL_LISTING_TTL_MS } from '../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import { AgentSessionPreSpawnError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { AGENT_MODEL_CATALOG_FAILURE_TTL_MS } from '../../native-chat/agent-model-catalog/agent-model-catalog-failures'
import { AgentModelCatalogStore } from '../../native-chat/agent-model-catalog/agent-model-catalog-store'
import type { InitializeResponse } from '../generated/acp-protocol.generated'
import { acpLaunchSpecFor } from '../launch/acp-launch-registry'
import { AcpAgentError } from '../transport/acp-errors'
import { createAcpModelCatalogProbe } from './acp-model-catalog-probe'

const ACCOUNT_HOME = { variable: 'GROK_HOME', path: '/fake/grok-home' }

const GROK_OFFLINE_INIT: InitializeResponse = {
  protocolVersion: 1,
  _meta: {
    modelState: {
      currentModelId: 'grok-4.6',
      availableModels: [
        {
          modelId: 'grok-4.6',
          name: 'Grok 4.6',
          _meta: {
            supportsReasoningEffort: true,
            reasoningEffort: 'high',
            reasoningEfforts: [
              { id: 'high', value: 'high', label: 'High Effort', default: true },
              { id: 'low', value: 'low', label: 'Low Effort', default: false }
            ]
          }
        }
      ]
    }
  }
}

const GROK_ONLINE_INIT: InitializeResponse = {
  protocolVersion: 1,
  _meta: {
    modelState: {
      currentModelId: 'grok-4.6',
      availableModels: [
        {
          modelId: 'grok-4.6',
          name: 'Grok 4.6',
          _meta: {
            contextWindows: [500000],
            supportsReasoningEffort: true,
            reasoningEffort: 'high',
            reasoningEfforts: [
              { id: 'high', value: 'high', label: 'High', default: true },
              { id: 'low', value: 'low', label: 'Low', default: false }
            ]
          }
        },
        {
          modelId: 'grok-5-preview',
          name: 'Grok 5 Preview',
          _meta: { contextWindows: [500000] }
        }
      ]
    }
  }
}

function grokProbe(initialize: () => Promise<InitializeResponse>) {
  const spec = acpLaunchSpecFor('grok')
  if (!spec) {
    throw new Error('grok launch spec missing')
  }
  return createAcpModelCatalogProbe(spec, {
    dataDirectory: '/fake/data',
    homePath: '/fake/home',
    resolveEnvironment: async () => ({}),
    resolveCommand: () => '/fake/grok',
    connect: () => ({
      initialize,
      requestSessionFreeExtension: async () => {
        throw new Error('unexpected session-free extension request')
      },
      close: async () => true,
      onExit: () => {}
    })
  })
}

it('shows bundled Grok options on first offline probe, retries after normal backoff, and replaces them once online', async () => {
  let now = 1_000_000
  let response = GROK_OFFLINE_INIT
  const store = new AgentModelCatalogStore({ now: () => now })
  const probe = grokProbe(async () => response)
  const list = () => probe(ACCOUNT_HOME)

  const resolved = await probe.resolve!(ACCOUNT_HOME, '')
  const firstSuccess = await resolved.run()
  expect(firstSuccess.offlineFallback).toBe(true)
  expect(firstSuccess.models.map((model) => model.id)).toEqual(['grok-4.6'])

  const firstEntry = await store.refresh('grok-fp', 'grok', list)
  expect(firstEntry?.models.map((model) => model.id)).toEqual(['grok-4.6'])
  expect(store.isStale(firstEntry!)).toBe(true)
  expect(store.failure('grok-fp')?.unavailable).toBeUndefined()
  expect(store.shouldRefresh('grok-fp')).toBe(false)

  now += AGENT_MODEL_CATALOG_FAILURE_TTL_MS - 1
  expect(store.shouldRefresh('grok-fp')).toBe(false)
  now += 1
  expect(store.shouldRefresh('grok-fp')).toBe(true)

  response = GROK_ONLINE_INIT
  const recovered = await store.refresh('grok-fp', 'grok', list)
  expect(recovered?.models.map((model) => model.id)).toEqual(['grok-4.6', 'grok-5-preview'])
  expect(store.isStale(recovered!)).toBe(false)
  expect(store.shouldRefresh('grok-fp')).toBe(false)
})

it('preserves a standing real Grok catalog on later offline fallback and marks discovery due with normal backoff', async () => {
  let now = 2_000_000
  let response = GROK_ONLINE_INIT
  const store = new AgentModelCatalogStore({ now: () => now })
  const probe = grokProbe(async () => response)
  const list = () => probe(ACCOUNT_HOME)

  const standing = await store.refresh('grok-fp', 'grok', list)
  expect(standing?.models.map((model) => model.id)).toEqual(['grok-4.6', 'grok-5-preview'])

  now += EXPIRING_AGENT_MODEL_LISTING_TTL_MS
  expect(store.shouldRefresh('grok-fp')).toBe(true)

  response = GROK_OFFLINE_INIT
  const fallbackResult = await store.refresh('grok-fp', 'grok', list)
  expect(fallbackResult).toBeNull()
  expect(store.get('grok-fp')).toBe(standing)
  expect(store.get('grok-fp')?.models.map((model) => model.id)).toEqual([
    'grok-4.6',
    'grok-5-preview'
  ])
  expect(store.isStale(standing!)).toBe(true)
  expect(store.failure('grok-fp')?.unavailable).toBeUndefined()
  expect(store.shouldRefresh('grok-fp')).toBe(false)
  expect(store.probeDue('grok-fp')).toBe(false)

  now += AGENT_MODEL_CATALOG_FAILURE_TTL_MS - 1
  expect(store.probeDue('grok-fp')).toBe(false)
  now += 1
  expect(store.shouldRefresh('grok-fp')).toBe(true)
  expect(store.probeDue('grok-fp')).toBe(true)
})

it('never overwrites a known availability verdict on offline fallback, with or without a standing catalog', async () => {
  let now = 3_000_000
  let nextInitialize: () => Promise<InitializeResponse> = async () => {
    throw new AcpAgentError(-32000, 'Authentication required')
  }
  const store = new AgentModelCatalogStore({ now: () => now })
  const probe = grokProbe(() => nextInitialize())
  const list = () => probe(ACCOUNT_HOME)

  await store.refresh('cold-fp', 'grok', list)
  expect(store.failure('cold-fp')?.unavailable).toEqual({ reason: 'notSignedIn' })

  now += AGENT_MODEL_CATALOG_FAILURE_TTL_MS
  expect(store.probeDue('cold-fp')).toBe(true)

  nextInitialize = async () => GROK_OFFLINE_INIT
  const coldFallback = await store.refresh('cold-fp', 'grok', list)
  expect(coldFallback?.models.map((model) => model.id)).toEqual(['grok-4.6'])
  expect(store.failure('cold-fp')?.unavailable).toEqual({ reason: 'notSignedIn' })
  expect(store.probeDue('cold-fp')).toBe(false)

  now += AGENT_MODEL_CATALOG_FAILURE_TTL_MS
  expect(store.probeDue('cold-fp')).toBe(true)

  nextInitialize = async () => GROK_ONLINE_INIT
  await store.refresh('cold-fp', 'grok', list)
  expect(store.failure('cold-fp')).toBeNull()
  expect(store.get('cold-fp')?.models.map((model) => model.id)).toEqual([
    'grok-4.6',
    'grok-5-preview'
  ])

  // Standing real catalog + known command refusal: offline fallback preserves both and backs off.
  store.probeFailed(
    'cold-fp',
    'grok',
    new AgentSessionPreSpawnError('grok command not runnable', {
      reason: 'agentCommandNotRunnable'
    })
  )
  now += AGENT_MODEL_CATALOG_FAILURE_TTL_MS
  expect(store.probeDue('cold-fp')).toBe(true)

  nextInitialize = async () => GROK_OFFLINE_INIT
  await store.refresh('cold-fp', 'grok', list)
  expect(store.get('cold-fp')?.models.map((model) => model.id)).toEqual([
    'grok-4.6',
    'grok-5-preview'
  ])
  expect(store.failure('cold-fp')?.unavailable).toEqual({ reason: 'agentCommandNotRunnable' })
  expect(store.failureDetail('cold-fp')).toBe('grok command not runnable')
  expect(store.probeDue('cold-fp')).toBe(false)
})
