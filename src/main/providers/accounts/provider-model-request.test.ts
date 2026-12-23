import { createServer } from 'node:http'
import { once } from 'node:events'
import { expect, it } from 'vitest'
import { requestProviderModels } from './provider-model-request'

it('does not forward credentials to redirects or echo secrets in discovered model IDs', async () => {
  const apiKey = 'test-only-key'
  const paths: string[] = []
  const server = createServer((request, response) => {
    paths.push(request.url ?? '')
    if (request.url === '/other/models') {
      response.writeHead(302, { location: '/v1/models' }).end()
    } else if (request.url === '/v1/models' && request.headers['x-api-key'] === apiKey) {
      response.end(
        JSON.stringify({
          data: [{ id: 'example' }, { id: 'example' }, { id: 'invalid model' }, { id: apiKey }]
        })
      )
    } else {
      response.writeHead(401).end(apiKey)
    }
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Expected an HTTP address.')
    }
    const baseUrl = `http://127.0.0.1:${address.port}`
    await expect(
      requestProviderModels({ provider: 'claude', baseUrl, apiKey }, fetch)
    ).resolves.toEqual(['example'])
    await expect(
      requestProviderModels({ provider: 'codex', baseUrl: `${baseUrl}/other`, apiKey }, fetch)
    ).rejects.toThrow('Could not read the provider model list.')
    expect(paths).toEqual(['/v1/models', '/other/models'])
  } finally {
    server.close()
  }
})
