import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { createFakeRpcClient } from '../mobile-web-shell/test-support/bridge-host-test-fakes'
import { noteListedBots, useBotAvatarUpload } from './bot-avatar-uploads'

// Over half the undrawn budget each, so two undrawn pictures can't both stay.
const PNG = 'A'.repeat(5 * 1024 * 1024)
const PICTURE = `data:image/png;base64,${PNG}`

describe('bot avatar uploads', () => {
  it('keeps drawn pictures and reads an undrawn one again once it was dropped past the budget', async () => {
    const client = createFakeRpcClient()
    const shown = new Map<string, string | null>()
    function Avatar({ botId }: { botId: string }) {
      shown.set(botId, useBotAvatarUpload(botId, `upload:${botId}`, 'host-1'))
      return null
    }
    const settle = () => act(async () => {})
    const answerNext = async () => {
      await settle()
      client.requests.at(-1)?.resolve({ id: 'r', ok: true, result: { png: PNG } })
      await settle()
    }
    const reads = () =>
      ['a', 'b', 'c'].map(
        (botId) =>
          client.requests.filter(
            (request) => JSON.stringify(request.args[1]) === JSON.stringify({ botId })
          ).length
      )
    let renderer!: ReactTestRenderer
    // A new generation remounts every avatar in one commit.
    const draw = async (ids: string[], generation = 0) => {
      act(() =>
        renderer.update(
          createElement(
            'View',
            null,
            ids.map((id) => createElement(Avatar, { key: `${generation}:${id}`, botId: id }))
          )
        )
      )
      await settle()
    }
    noteListedBots(
      client,
      'host-1',
      ['a', 'b', 'c'].map((id) => ({ id, avatar: `upload:${id}` }))
    )
    act(() => {
      renderer = create(createElement('View'))
    })

    await draw(['a', 'b'])
    await answerNext()
    await answerNext()
    await draw(['b'])
    await draw(['b', 'c'])
    await answerNext()
    await draw(['b'])
    await draw(['a', 'b', 'c'])
    expect(shown.get('b')).toBe(PICTURE)
    expect(shown.get('c')).toBe(PICTURE)
    expect(reads()).toEqual([2, 1, 1])

    await answerNext()
    await draw(['a', 'b', 'c'], 1)
    expect([shown.get('a'), shown.get('b'), shown.get('c')]).toEqual([PICTURE, PICTURE, PICTURE])
    expect(reads()).toEqual([2, 1, 1])
    act(() => renderer.unmount())
  })

  it('draws each host’s same-id upload from that host’s own client', async () => {
    const botId = 'twin'
    const hostA = { key: 'host-a\nlocal', client: createFakeRpcClient(), png: 'AAAA' }
    const hostB = { key: 'host-b\nlocal', client: createFakeRpcClient(), png: 'BBBB' }
    const shown = new Map<string, string | null>()
    function Avatar({ name, hostKey }: { name: string; hostKey?: string }) {
      shown.set(name, useBotAvatarUpload(botId, 'upload:v1', hostKey))
      return null
    }
    const settle = () => act(async () => {})
    noteListedBots(hostA.client, hostA.key, [{ id: botId, avatar: 'upload:v1' }])
    noteListedBots(hostB.client, hostB.key, [{ id: botId, avatar: 'upload:v1' }])
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(
        createElement(
          'View',
          null,
          createElement(Avatar, { key: 'a', name: 'A', hostKey: hostA.key }),
          createElement(Avatar, { key: 'b', name: 'B', hostKey: hostB.key }),
          createElement(Avatar, { key: 'none', name: 'none' })
        )
      )
    })
    await settle()
    expect(hostA.client.requests.map((request) => request.args[1])).toEqual([{ botId }])
    expect(hostB.client.requests).toHaveLength(0)
    hostA.client.requests[0]?.resolve({ id: 'a', ok: true, result: { png: hostA.png } })
    await settle()
    expect(shown.get('A')).toBe(`data:image/png;base64,${hostA.png}`)
    expect(shown.get('B')).toBeNull()
    expect(hostB.client.requests.map((request) => request.args[1])).toEqual([{ botId }])
    hostB.client.requests[0]?.resolve({ id: 'b', ok: true, result: { png: hostB.png } })
    await settle()
    expect(shown.get('B')).toBe(`data:image/png;base64,${hostB.png}`)
    expect(shown.get('A')).not.toBe(shown.get('B'))
    expect(shown.get('none')).toBeNull()
    act(() => renderer.unmount())
  })
})
