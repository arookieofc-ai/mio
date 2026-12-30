import { expect, it } from 'vitest'
import { EditorContextChannels } from './editor-context-channel'
import type {
  EditorContextEvent,
  EditorContextPayload
} from '../../shared/rpc-contract/editor/editor-context'

const owner = { worktreeId: 'w', root: '/project', caller: 'paired-a' }
const caller = { kind: 'paired-device', deviceId: 'paired-a', agent: true } as const
const files: EditorContextPayload = {
  scope: 'files',
  files: [{ path: 'src/app.ts', dirty: true, language: 'typescript' }],
  truncated: false
}

it('requires the same pairing, root, live request and approved scope even across a reconnect', async () => {
  const channel = new EditorContextChannels()
  let id = ''
  const receive = (event: EditorContextEvent) => {
    if (event.kind === 'request') {
      id = event.id
    }
  }
  const revoke = channel.connect(owner, receive)
  await expect(
    channel.request(owner, { ...caller, deviceId: 'paired-b' }, 'files')
  ).rejects.toThrow()
  await expect(channel.request({ ...owner, root: '/other' }, caller, 'files')).rejects.toThrow()
  const pending = channel.request(owner, caller, 'selection')
  const old = id
  expect(channel.answer(owner, id, files)).toBe(false)
  revoke()
  await expect(pending).rejects.toThrow()
  channel.connect(owner, receive)
  const next = channel.request(owner, caller, 'files')
  expect(channel.answer(owner, old, files)).toBe(false)
  expect(channel.answer({ ...owner, caller: 'paired-b' }, id, files)).toBe(false)
  expect(channel.answer(owner, id, files)).toBe(true)
  await expect(next).resolves.toEqual(files)
  expect(channel.answer(owner, id, files)).toBe(false)
})

it('discards a late approval after cancellation and permits a new request', async () => {
  const channel = new EditorContextChannels()
  const controller = new AbortController()
  let id = ''
  channel.connect(owner, (event) => {
    if (event.kind === 'request') {
      id = event.id
    }
  })
  const pending = channel.request(owner, caller, 'files', controller.signal)
  controller.abort()
  await expect(pending).rejects.toThrow()
  expect(channel.answer(owner, id, files)).toBe(false)
  const next = channel.request(owner, caller, 'files')
  expect(channel.answer(owner, id, null)).toBe(true)
  await expect(next).rejects.toThrow()
})

it('isolates repeat approvals across MCP processes, CLI calls and editor reconnections', async () => {
  const channel = new EditorContextChannels()
  let handle: string | undefined
  const receive = (event: EditorContextEvent) => {
    if (event.kind === 'request') {
      handle = event.sessionId
      channel.answer(owner, event.id, files)
    }
  }
  const disconnect = channel.connect(owner, receive)
  const read = async (session?: string) => {
    await channel.request(owner, caller, 'files', undefined, session)
    return handle
  }
  const original = await read('first')
  expect(original).toBeDefined()
  expect(original).not.toBe('first')
  expect(await read('first')).toBe(original)
  expect(await read('second')).not.toBe(original)
  expect(await read()).toBeUndefined()
  const beforeReconnect = await read('first')
  disconnect()
  channel.connect(owner, receive)
  expect(await read('first')).not.toBe(beforeReconnect)
})
