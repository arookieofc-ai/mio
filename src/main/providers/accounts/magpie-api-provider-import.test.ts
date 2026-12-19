import { describe, expect, it } from 'vitest'
import { parseMagpieApiProviders, resolveMagpieConfigDir } from './magpie-api-provider-import'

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
