import { describe, expect, it } from 'vitest'
import type { HostProfile } from '../../host-catalog/host-profile'
import { RPC_RECONNECT_ATTEMPT_LIMIT } from '../rpc/rpc-client-reconnect-schedule'
import {
  createHomeAutoConnectStallState,
  HOME_AUTO_CONNECT_LIMIT,
  HOME_AUTO_CONNECT_MAX_HOSTS,
  reconcileHomeStallState,
  selectHomeAutoConnectHostIds,
  type HomeAutoConnectClientSnapshot,
  type HomeAutoConnectStallState
} from './home-host-auto-connect'

const relay = {
  v: 1 as const,
  directorUrl: 'https://d.test',
  cellUrl: 'https://c.test',
  assignmentEpoch: 1,
  relayHostId: 'relay_host_0001x',
  e2eeFraming: 2 as const
}

const host = (id: string, lastConnected: number, withRelay = false): HostProfile => ({
  id,
  name: id,
  endpoint: `ws://192.168.1.${lastConnected % 250}:6768`,
  deviceToken: `tok-${id}`,
  publicKeyB64: `pk-${id}`,
  lastConnected,
  ...(withRelay ? { relay } : {})
})

const snap = (
  hostId: string,
  overrides: Partial<HomeAutoConnectClientSnapshot> = {}
): HomeAutoConnectClientSnapshot => ({
  hostId,
  state: 'connecting',
  pairingRejected: false,
  relayHostReachability: 'connecting',
  reconnectAttempts: 0,
  lastConnectedAt: null,
  ...overrides
})

const rec = (id: string, reconnectAttempts: number, lastConnectedAt: number | null = null) =>
  snap(id, { state: 'reconnecting', reconnectAttempts, lastConnectedAt })
const ok = (id: string, lastConnectedAt = 1_000) =>
  snap(id, { state: 'connected', lastConnectedAt })
const step = (
  state: HomeAutoConnectStallState,
  clients: HomeAutoConnectClientSnapshot[],
  hosts: readonly HostProfile[],
  online = true
) => reconcileHomeStallState(state, clients, hosts, HOME_AUTO_CONNECT_LIMIT, online)
const pick = (hosts: readonly HostProfile[], state: HomeAutoConnectStallState) =>
  selectHomeAutoConnectHostIds(hosts, HOME_AUTO_CONNECT_LIMIT, state.stalledHostIds)

describe('home-host-auto-connect', () => {
  it('admits host 4 after 3 direct failures, keeps it open during trickle retries, and reclaims on reconnect', () => {
    const hosts = [host('h1', 400), host('h2', 300), host('h3', 200), host('h4', 100)]
    const [h1, h3, h4] = [ok('h1'), ok('h3'), ok('h4', 2_000)]
    let state = step(createHomeAutoConnectStallState(), [h1, rec('h2', 2), h3], hosts)
    expect(state.stalledHostIds.size).toBe(0)
    state = step(state, [h1, rec('h2', 3), h3], hosts)
    expect(pick(hosts, state)).toEqual(['h1', 'h2', 'h3', 'h4'])
    state = step(
      state,
      [h1, snap('h2', { state: 'connecting', reconnectAttempts: 4 }), h3, h4],
      hosts
    )
    expect(pick(hosts, state)).toEqual(['h1', 'h2', 'h3', 'h4'])
    state = step(state, [h1, ok('h2', 3_000), h3, h4], hosts)
    expect([state.stalledHostIds.size, pick(hosts, state)]).toEqual([0, ['h1', 'h2', 'h3']])
  })

  it('gives restarting direct hosts 6 attempts and does not stall Relay hosts while dialing or cell-unreachable', () => {
    const hosts = [host('h1', 400), host('h2', 300, true), host('h3', 200), host('h4', 100, true)]
    const relayed = (id: string, reachability: 'unreachable' | 'host-offline', attempts: number) =>
      snap(id, {
        state: 'disconnected',
        relayHostReachability: reachability,
        reconnectAttempts: attempts
      })
    let state = step(
      createHomeAutoConnectStallState(),
      [rec('h1', 5, 500), relayed('h2', 'unreachable', 4)],
      hosts
    )
    expect(state.stalledHostIds.size).toBe(0)
    state = step(
      state,
      [snap('h2', { state: 'connecting', relayHostReachability: 'host-offline' })],
      hosts
    )
    expect(state.stalledHostIds.size).toBe(0)
    const stalled = [
      rec('h1', 6, 500),
      relayed('h2', 'host-offline', 2),
      relayed('h4', 'unreachable', RPC_RECONNECT_ATTEMPT_LIMIT)
    ]
    expect([...step(state, stalled, hosts).stalledHostIds].sort()).toEqual(['h1', 'h2', 'h4'])
  })

  it('counts fresh failures after offline periods, avoids churn, and caps waves at 6', () => {
    const empty = createHomeAutoConnectStallState()
    const many = Array.from({ length: 10 }, (_, i) => host(`h${i + 1}`, 1_000 - i * 100))
    const wave1 = pick(many, empty)
    const allRec = (ids: string[], attempts: number) => ids.map((id) => rec(id, attempts))
    expect([wave1, step(empty, [rec('h5', 5)], many)]).toEqual([['h1', 'h2', 'h3'], empty])
    let state = step(empty, allRec(wave1, 8), many, false)
    state = step(state, [rec('h1', 9), rec('h2', 1), rec('h3', 1)], many, true)
    expect(state.stalledHostIds.size).toBe(0)
    state = step(state, [rec('h1', 11), rec('h2', 3), rec('h3', 3)], many, true)
    const wave2 = pick(many, state)
    expect(wave2).toEqual(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
    expect(wave2).toHaveLength(HOME_AUTO_CONNECT_MAX_HOSTS)
    const recovered = step(
      step(state, allRec(wave2, 11), many),
      wave1.map((id) => ok(id, 5_000)),
      many
    )
    expect(recovered.stalledHostIds.size).toBe(0)
  })
})
