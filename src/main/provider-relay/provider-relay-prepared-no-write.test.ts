import { expect, it } from 'vitest'
import { preparedRelayConnection } from './provider-relay-prepared-no-write'

it('only the socket that prepared the launch can prove a disconnect before dispatch', () => {
  let connected = true
  let generation = 7
  let instance = 'original'
  const connection = preparedRelayConnection({
    getDaemonIdentity: () => (connected ? { pid: 1, startedAtMs: 1, launchNonce: instance } : null),
    getAuthenticatedConnectionGeneration: () => generation,
    isConnected: () => connected
  })
  expect(connection()).toBe('connected')
  connected = false
  expect(connection()).toBe('disconnected')
  connected = true
  instance = 'replacement'
  expect(connection()).toBe('changed')
  generation++
  instance = 'original'
  expect(connection()).toBe('changed')
  connected = false
  expect(connection()).toBe('changed')
})
