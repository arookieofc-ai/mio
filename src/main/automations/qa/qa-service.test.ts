import { createHmac } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createQaService } from './qa-service'

const effects = {
  async test() {
    return { passed: true, output: 'ok' }
  },
  async verify() {},
  async submit() {
    return undefined
  },
  async inspect() {
    return {
      ticket: { number: 1, url: 'https://github.com/example/repo/issues/1' },
      feedback: [],
      closed: false
    }
  },
  async summarize() {
    return ''
  }
}

async function postWebhook(baseUrl: string, path: string, body: string, event: string) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request(
      `${baseUrl}${path}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(body)),
          'x-github-event': event,
          'x-github-delivery': `${event}-delivery`,
          'x-hub-signature-256': `sha256=${createHmac('sha256', 'app-secret')
            .update(body)
            .digest('hex')}`
        }
      },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
        response.once('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8')
          })
        )
      }
    )
    req.once('error', reject)
    req.end(body)
  })
}

describe('QA service', () => {
  it('exposes the App callback before a GitHub App secret is configured', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'mio-qa-service-'))
    const service = await createQaService({ userDataPath, effects })

    try {
      expect(service.receiver).not.toBeNull()
      await expect(service.start()).resolves.toMatchObject({ host: '127.0.0.1' })
    } finally {
      await service.stop()
      rmSync(userDataPath, { recursive: true, force: true })
    }
  })

  it('loads the App secret and starts the webhook receiver', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'mio-qa-service-'))
    writeFileSync(
      join(userDataPath, 'qa-github-app.json'),
      JSON.stringify({ webhookSecret: 'app-secret' })
    )
    const service = await createQaService({ userDataPath, effects })

    try {
      expect(service.receiver).not.toBeNull()
      await expect(service.start()).resolves.toMatchObject({ host: '127.0.0.1' })
    } finally {
      await service.stop()
      rmSync(userDataPath, { recursive: true, force: true })
    }
  })

  it('passes an App comment through the receiver and QaEngine', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'mio-qa-service-'))
    const publishSummary = vi.fn(async () => {})
    const integrationEffects = {
      ...effects,
      async submit() {
        return { number: 1, url: 'https://github.com/arookieofc/orca/issues/1' }
      },
      publishSummary
    }
    const service = await createQaService({
      userDataPath,
      effects: integrationEffects,
      webhookSecret: 'app-secret',
      appWebhookSecret: 'app-secret'
    })
    const marker = '<!-- orca-qa:run-1:abcdef1 -->'

    try {
      const address = await service.start()
      if (!address) {
        throw new Error('Webhook receiver did not start')
      }
      const run = service.engine.start({
        id: 'run-1',
        automationId: 'automation-1',
        workspaceId: 'workspace-1',
        title: 'QA integration',
        rule: {
          cwd: userDataPath,
          command: 'true',
          project: { provider: 'github', host: 'github.com', owner: 'arookieofc', repo: 'orca' },
          ai: false
        }
      })
      await service.engine.drain()
      const submitted = service.engine.store.get(run.id)
      expect(submitted?.ticket?.number).toBe(1)
      service.registerRun({
        runId: run.id,
        owner: 'arookieofc',
        repo: 'orca',
        issueNumber: 1,
        marker
      })
      const installation = JSON.stringify({
        action: 'created',
        installation: {
          id: 42,
          account: { login: 'arookieofc', type: 'User' },
          repository_selection: 'selected',
          repositories: [{ full_name: 'arookieofc/orca' }]
        }
      })
      await expect(
        postWebhook(
          `http://${address.host}:${address.port}`,
          '/github/app/webhook',
          installation,
          'installation'
        )
      ).resolves.toMatchObject({
        status: 202
      })

      const comment = JSON.stringify({
        action: 'created',
        installation: { id: 42 },
        repository: { full_name: 'arookieofc/orca' },
        issue: { number: 1, body: marker },
        comment: {
          body: '请修复登录失败',
          html_url: 'https://github.com/arookieofc/orca/issues/1#issuecomment-1'
        },
        sender: { login: 'reviewer', type: 'User' }
      })
      await expect(
        postWebhook(
          `http://${address.host}:${address.port}`,
          '/github/app/webhook',
          comment,
          'issue_comment'
        )
      ).resolves.toMatchObject({
        status: 202,
        body: expect.stringContaining('accepted')
      })
      const summarized = service.engine.store.get(run.id)
      expect(summarized?.feedback).toHaveLength(1)
      expect(summarized?.summary).toContain('请修复登录失败')
      expect(summarized?.pipeline.stages.decision).toBe('active')
      expect(publishSummary).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'run-1' }),
        expect.stringContaining('请修复登录失败')
      )
    } finally {
      await service.stop()
      rmSync(userDataPath, { recursive: true, force: true })
    }
  })

  it('recovers feedback when the webhook delivery was missed', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'mio-qa-service-'))
    const integrationEffects = {
      ...effects,
      async submit() {
        return { number: 2, url: 'https://github.com/arookieofc/orca/issues/2' }
      },
      async inspect() {
        return {
          ticket: { number: 2, url: 'https://github.com/arookieofc/orca/issues/2' },
          feedback: [
            {
              id: 'github:comment-2',
              author: 'reviewer',
              body: '补充测试反馈',
              url: 'https://github.com/arookieofc/orca/issues/2#issuecomment-2'
            }
          ],
          closed: false
        }
      }
    }
    const service = await createQaService({ userDataPath, effects: integrationEffects })

    try {
      await service.start()
      const run = service.engine.start({
        id: 'run-sync-1',
        automationId: 'automation-1',
        workspaceId: 'workspace-1',
        title: 'QA sync fallback',
        rule: {
          cwd: userDataPath,
          command: 'true',
          project: { provider: 'github', host: 'github.com', owner: 'arookieofc', repo: 'orca' },
          ai: false
        }
      })
      await service.engine.drain()
      const waiting = service.engine.store.get(run.id)
      expect(waiting?.pipeline.stages.waiting).toBe('active')

      await service.engine.sync(waiting!)
      await service.engine.drain()
      const recovered = service.engine.store.get(run.id)
      expect(recovered?.feedback).toHaveLength(1)
      expect(recovered?.summary).toContain('补充测试反馈')
      expect(recovered?.pipeline.stages.decision).toBe('active')
    } finally {
      await service.stop()
      rmSync(userDataPath, { recursive: true, force: true })
    }
  })
})
