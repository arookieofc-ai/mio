import { createHmac } from 'node:crypto'
import { request } from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import { GitHubQaWebhookReceiver } from './github-webhook-receiver'

async function getReceiverPath(baseUrl: string, path: string) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request(`${baseUrl}${path}`, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
      response.once('end', () =>
        resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
      )
    })
    req.once('error', reject)
    req.end()
  })
}

async function postReceiverPath(
  baseUrl: string,
  path: string,
  body: string,
  headers: Record<string, string>
) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request(`${baseUrl}${path}`, { method: 'POST', headers }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
      response.once('end', () =>
        resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
      )
    })
    req.once('error', reject)
    req.end(body)
  })
}

describe('GitHub App manifest callback', () => {
  it('requires a pending state and consumes it after a successful callback', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 42,
          slug: 'mio-qa',
          webhook_secret: 'app-secret',
          pem: 'private-key'
        }),
        { status: 201 }
      )
    )
    vi.stubGlobal('fetch', fetchImpl)
    const onAppCreated = vi.fn(async () => {})
    const onAppInstalled = vi.fn()
    const receiver = new GitHubQaWebhookReceiver({
      secret: 'secret',
      stateFile: ':memory:',
      sink: async () => {},
      onAppCreated,
      onAppInstalled
    })
    const { host, port } = await receiver.start()
    const baseUrl = `http://${host}:${port}`

    try {
      const createResponse = await getReceiverPath(baseUrl, '/github/app/create')
      const html = createResponse.body
      const state = /name="state" value="([^"]+)"/.exec(html)?.[1]
      expect(state).toBeTruthy()
      await expect(
        getReceiverPath(baseUrl, '/github/app/installed?code=code&state=wrong')
      ).resolves.toMatchObject({ status: 400 })
      expect(fetchImpl).not.toHaveBeenCalled()

      await expect(
        getReceiverPath(
          baseUrl,
          `/github/app/installed?code=code&state=${encodeURIComponent(state!)}&installation_id=42`
        )
      ).resolves.toMatchObject({ status: 200 })
      expect(fetchImpl).toHaveBeenCalledOnce()
      expect(onAppCreated).toHaveBeenCalledOnce()
      expect(onAppInstalled).toHaveBeenCalledWith('42')

      await expect(
        getReceiverPath(
          baseUrl,
          `/github/app/installed?code=code&state=${encodeURIComponent(state!)}`
        )
      ).resolves.toMatchObject({ status: 400 })
      expect(fetchImpl).toHaveBeenCalledOnce()
    } finally {
      await receiver.stop()
      vi.unstubAllGlobals()
    }
  })

  it('does not authorize every repository from the callback installation id alone', async () => {
    const webhookSecret = 'app-secret'
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: 42, webhook_secret: webhookSecret, pem: 'private-key' }), {
        status: 201
      })
    )
    vi.stubGlobal('fetch', fetchImpl)
    const receiver = new GitHubQaWebhookReceiver({
      secret: 'bootstrap-secret',
      stateFile: ':memory:',
      sink: async () => {}
    })
    receiver.registerRun({
      runId: 'run-1',
      owner: 'arookieofc',
      repo: 'orca',
      issueNumber: 7,
      marker: '<!-- orca-qa:run-1:abcdef1 -->'
    })
    const { host, port } = await receiver.start()
    const baseUrl = `http://${host}:${port}`

    try {
      const createResponse = await getReceiverPath(baseUrl, '/github/app/create')
      const state = /name="state" value="([^"]+)"/.exec(createResponse.body)?.[1]
      expect(state).toBeTruthy()
      await getReceiverPath(
        baseUrl,
        `/github/app/installed?code=code&state=${encodeURIComponent(state!)}&installation_id=42`
      )

      const body = JSON.stringify({
        action: 'created',
        installation: { id: 42 },
        repository: { full_name: 'arookieofc/orca' },
        issue: { number: 7, body: '<!-- orca-qa:run-1:abcdef1 -->' },
        comment: {
          body: 'feedback',
          html_url: 'https://github.com/arookieofc/orca/issues/7#issuecomment-1'
        },
        sender: { login: 'reviewer', type: 'User' }
      })
      const signature = `sha256=${createHmac('sha256', webhookSecret).update(body).digest('hex')}`
      await expect(
        postReceiverPath(baseUrl, '/github/app/webhook', body, {
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(body)),
          'x-github-event': 'issue_comment',
          'x-github-delivery': 'delivery-1',
          'x-hub-signature-256': signature
        })
      ).resolves.toMatchObject({
        status: 202,
        body: expect.stringContaining('installation_not_authorized')
      })
    } finally {
      await receiver.stop()
      vi.unstubAllGlobals()
    }
  })
})
