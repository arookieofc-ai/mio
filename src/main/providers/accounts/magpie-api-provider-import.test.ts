import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  parseMagpieApiProviders,
  parseMagpieServices,
  readMagpieServices,
  resolveMagpieConfigDir
} from './magpie-api-provider-import'

describe('Magpie API provider import', () => {
  it('maps compatible providers without accepting an insecure endpoint', () => {
    const result = parseMagpieApiProviders(
      JSON.stringify({
        providers: [
          {
            id: 'claude-source',
            name: 'Claude source',
            key: 'test-key',
            anthropic: 'https://api.example.test/anthropic',
            responses: null,
            models: ['claude-sonnet', 'claude-sonnet']
          },
          {
            id: 'codex-source',
            name: 'Codex source',
            key: 'test-key-2',
            anthropic: null,
            responses: 'http://public.example.test/v1',
            baseAPI: 'responses',
            models: ['gpt-test']
          },
          {
            id: 'local-source',
            name: 'Local source',
            key: 'test-key-3',
            anthropic: 'http://127.0.0.1:8080',
            responses: null,
            models: ['claude-local']
          }
        ]
      }),
      'claude'
    )

    expect(result.candidates).toEqual([
      expect.objectContaining({
        sourceId: 'claude-source',
        provider: 'claude',
        label: 'Claude source',
        baseUrl: 'https://api.example.test/anthropic',
        models: ['claude-sonnet'],
        apiKey: 'test-key'
      }),
      expect.objectContaining({
        sourceId: 'local-source',
        baseUrl: 'http://127.0.0.1:8080'
      })
    ])
    expect(result.ignored).toBe(1)
  })

  it('selects Responses providers for Codex', () => {
    const result = parseMagpieApiProviders(
      JSON.stringify({
        providers: [
          {
            id: 'codex-source',
            name: '',
            key: 'test-key',
            responses: 'https://api.example.test/v1',
            anthropic: null,
            baseAPI: 'responses',
            models: ['gpt-test']
          }
        ]
      }),
      'codex'
    )

    expect(result.candidates[0]).toMatchObject({
      provider: 'codex',
      label: 'codex-source',
      baseUrl: 'https://api.example.test/v1'
    })
  })

  it('uses the explicit Magpie config directory before platform defaults', () => {
    expect(
      resolveMagpieConfigDir({
        configDir: 'C:/magpie-test',
        platform: 'win32',
        homeDir: 'C:/Users/test'
      })
    ).toBe('C:\\magpie-test')
  })
})

describe('Magpie API provider discovery', () => {
  it('reads key and keys with deduplication and stable per-key identities', () => {
    const parse = (primary: string | undefined, keys: unknown[]) =>
      parseMagpieApiProviders(
        JSON.stringify({
          providers: [
            {
              id: 'relay',
              name: 'Relay',
              ...(primary ? { key: primary } : {}),
              keys,
              responses: 'https://relay.example.test/v1',
              models: ['gpt-test']
            }
          ]
        }),
        'codex'
      )

    const withPrimary = parse('first', [
      { name: 'Second', key: 'second' },
      { key: 'first' },
      { key: 'second' }
    ])
    expect(withPrimary.candidates.map((candidate) => candidate.apiKey)).toEqual(['first', 'second'])
    expect(withPrimary.ignored).toBe(0)
    expect(withPrimary.candidates[0]?.sourceId).toBe('relay')
    const secondId = withPrimary.candidates[1]?.sourceId
    expect(secondId).toMatch(/^relay#[0-9a-f]{10}$/)
    expect(secondId).not.toContain('second')

    const reordered = parse('first', [{ key: 'second' }])
    expect(reordered.candidates[1]?.sourceId).toBe(secondId)

    const keysOnly = (keys: unknown[]) => parse(undefined, keys)
    const forward = keysOnly([{ key: 'one' }, { key: 'two' }])
    const backward = keysOnly([{ key: 'two' }, { key: 'one' }])
    const forwardIds = new Map(forward.candidates.map((item) => [item.apiKey, item.sourceId]))
    const backwardIds = new Map(backward.candidates.map((item) => [item.apiKey, item.sourceId]))
    expect(forwardIds).toEqual(backwardIds)
    expect(forwardIds.size).toBe(2)
  })

  it('restricts legacy keys to their configured protocol', () => {
    const result = parseMagpieApiProviders(
      JSON.stringify({
        providers: [
          {
            id: 'relay',
            name: 'Relay',
            key: 'openai-key',
            keyProtocol: 'chat',
            keys: [
              { name: 'Claude', key: 'claude-key', protocol: 'anthropic' },
              { key: 'responses-key', protocol: 'responses' }
            ],
            chat: 'https://relay.example.test/v1',
            responses: 'https://relay.example.test/v1',
            anthropic: 'https://relay.example.test',
            models: ['test-model']
          }
        ]
      }),
      'claude'
    )

    expect(result.candidates.map((candidate) => candidate.apiKey)).toEqual(['claude-key'])
    expect(result.ignored).toBe(0)
  })

  it('keeps missing models empty for services but skips invalid legacy entries', () => {
    const contents = JSON.stringify({
      providers: [
        {
          id: 'no-models',
          name: 'No models',
          key: 'test-key',
          anthropic: 'https://api.example.test',
          responses: 'https://api.example.test/v1'
        }
      ]
    })

    const services = parseMagpieServices(contents)
    expect(services).toEqual({
      services: [
        {
          sourceId: 'no-models',
          label: 'No models',
          endpoints: {
            responses: 'https://api.example.test/v1',
            anthropic: 'https://api.example.test'
          },
          apiKeys: ['test-key'],
          models: []
        }
      ],
      ignored: 0
    })

    const legacy = parseMagpieApiProviders(contents, 'claude')
    expect(legacy).toEqual({ candidates: [], ignored: 1 })
  })

  it('supports more than 64 models in both discovery exports', () => {
    const models = Array.from({ length: 80 }, (_, index) => `model-${index}`)
    const contents = JSON.stringify({
      providers: [
        {
          id: 'many-models',
          name: 'Many models',
          key: 'test-key',
          responses: 'https://api.example.test/v1',
          models: [...models, models[0]]
        }
      ]
    })

    expect(parseMagpieServices(contents).services[0]?.models).toEqual(models)
    expect(parseMagpieApiProviders(contents, 'codex').candidates[0]?.models).toEqual(models)
  })

  it('exports all four safe endpoints and drops unsafe endpoints', () => {
    const contents = JSON.stringify({
      providers: [
        {
          id: 'four',
          name: 'Four protocols',
          key: 'test-key',
          chat: 'https://api.example.test/v1',
          responses: 'http://public.example.test/v1',
          anthropic: 'https://api.example.test',
          gemini: 'http://127.0.0.1:8080/v1beta',
          models: ['test-model']
        },
        {
          id: 'unsafe',
          name: 'Unsafe',
          key: 'unsafe-key',
          responses: 'http://public.example.test/v1',
          models: ['test-model']
        },
        {
          id: 'four',
          name: 'Duplicate id',
          key: 'duplicate-key',
          chat: 'https://api.example.test/v1',
          models: ['test-model']
        }
      ]
    })

    expect(parseMagpieServices(contents)).toEqual({
      services: [
        {
          sourceId: 'four',
          label: 'Four protocols',
          endpoints: {
            chat: 'https://api.example.test/v1',
            anthropic: 'https://api.example.test',
            gemini: 'http://127.0.0.1:8080/v1beta'
          },
          apiKeys: ['test-key'],
          models: ['test-model']
        }
      ],
      ignored: 2
    })
    expect(
      parseMagpieServices(
        JSON.stringify({
          providers: [
            {
              id: 'unsafe',
              name: 'Unsafe',
              key: 'unsafe-key',
              responses: 'http://public.example.test/v1',
              models: ['test-model']
            }
          ]
        })
      )
    ).toEqual({ services: [], ignored: 1 })
  })

  it('reads providers.json from an explicit config directory', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mio-magpie-providers-'))
    try {
      expect(await readMagpieServices({ configDir: directory })).toEqual({
        services: [],
        ignored: 0
      })
      await writeFile(
        join(directory, 'providers.json'),
        JSON.stringify({
          providers: [
            {
              id: 'local',
              name: 'Local',
              key: 'test-key',
              chat: 'https://api.example.test/v1',
              models: ['test-model']
            }
          ]
        })
      )
      const result = await readMagpieServices({ configDir: directory })
      expect(result.services.map((service) => service.sourceId)).toEqual(['local'])
      expect(result.ignored).toBe(0)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
