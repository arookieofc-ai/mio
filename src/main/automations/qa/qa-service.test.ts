import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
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
})
