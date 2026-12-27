import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ComposioApi } from './composio-api'
import { ComposioCleanup, composioProjectOf } from './composio-cleanup'

describe('ComposioCleanup', () => {
  let dir: string
  let file: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mio-composio-cleanup-'))
    file = join(dir, 'composio-pending-cleanup.json')
  })

  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('keeps an unreadable pending list instead of replacing it', async () => {
    if (process.platform === 'win32') {
      return
    }
    symlinkSync(file, file)

    await new ComposioCleanup(file).add({ botId: 'bot-a', project: null })

    expect(() => readFileSync(file)).toThrow()
  })

  it('removes an unowned bot once per project and keeps it for another project', async () => {
    const cleanup = new ComposioCleanup(file)
    await cleanup.add({ botId: 'bot-a', project: null })
    const signIns = new Set(['key-a', 'key-b'])
    let requests = 0
    const drain = async (key: string) => {
      requests = 0
      const api = new ComposioApi(key, async (input, init) => {
        requests += 1
        if (init?.method === 'DELETE') {
          signIns.delete(key)
          return Response.json({})
        }
        const held = String(input).includes('/connected_accounts') && signIns.has(key)
        return Response.json({
          items: held ? [{ id: 'account', toolkit: { slug: 'gmail' }, status: 'ACTIVE' }] : []
        })
      })
      await cleanup.drain(api, key, () => false)
    }

    await drain('key-a')
    expect([...signIns]).toEqual(['key-a', 'key-b'])

    await drain('key-a')
    expect(requests).toBe(0)

    await drain('key-b')
    expect([...signIns]).toEqual([])
    expect(await cleanup.pending()).toEqual([
      {
        botId: 'bot-a',
        project: null,
        tried: [composioProjectOf('key-a'), composioProjectOf('key-b')]
      }
    ])
  })
})
