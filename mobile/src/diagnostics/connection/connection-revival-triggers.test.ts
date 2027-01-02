import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connectivityHandoffs } from '../../transport/connection/connectivity-handoff'

type NetworkState = {
  type: string
  isConnected: boolean
  isInternetReachable?: boolean
}

let appStateHandler: ((state: string) => void) | null = null
let networkHandler: ((state: NetworkState) => void) | null = null
let initialState: Promise<NetworkState>
let currentIp = '192.168.1.42'
let currentOs = 'android'
let currentAppState = 'active'

vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return currentOs
    }
  },
  AppState: {
    get currentState() {
      return currentAppState
    },
    addEventListener: (_event: string, handler: (state: string) => void) => (
      (appStateHandler = handler),
      { remove: () => void (appStateHandler = null) }
    )
  }
}))

vi.mock('expo-network', () => ({
  addNetworkStateListener: (handler: (state: NetworkState) => void) => (
    (networkHandler = handler),
    { remove: () => void (networkHandler = null) }
  ),
  getNetworkStateAsync: () => initialState,
  getIpAddressAsync: () => Promise.resolve(currentIp)
}))

import { subscribeConnectionRevivalTriggers } from './connection-revival-triggers'

const WIFI = 'WIFI'
const CELLULAR = 'CELLULAR'
const NONE = 'NONE'

const net = (type: string, isConnected: boolean, isInternetReachable = isConnected) =>
  ({ type, isConnected, isInternetReachable }) satisfies NetworkState
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const fire = (type: string, connected: boolean, reachable = connected) => {
  networkHandler?.(net(type, connected, reachable))
  return flush()
}

describe('subscribeConnectionRevivalTriggers', () => {
  beforeEach(() => {
    currentOs = 'android'
    currentAppState = 'active'
    currentIp = '192.168.1.42'
    initialState = Promise.resolve(net(WIFI, true))
  })

  afterEach(() => {
    appStateHandler = null
    networkHandler = null
  })

  it('deduplicates Android repeats on unchanged IP while nudging IP, type, iOS updates, and offline cold start', async () => {
    const reasons: ('app-resume' | 'network-change')[] = []
    const unsubscribe = subscribeConnectionRevivalTriggers((reason) => reasons.push(reason))
    await flush()
    const handoffs = connectivityHandoffs.current()
    for (let i = 0; i < 16; i++) {
      await fire(WIFI, true)
    }
    expect([reasons, connectivityHandoffs.current()]).toEqual([[], handoffs])
    currentIp = '100.64.1.2'
    await fire(WIFI, true)
    await fire(WIFI, true)
    currentIp = '10.0.5.19'
    await fire(WIFI, true, false)
    currentIp = '0.0.0.0'
    await fire(CELLULAR, true)
    currentIp = '100.64.2.3'
    await fire(CELLULAR, true)
    currentAppState = 'background'
    appStateHandler?.('background')
    currentAppState = 'active'
    appStateHandler?.('active')
    expect([reasons, connectivityHandoffs.current()]).toEqual([
      ['network-change', 'network-change', 'network-change', 'network-change', 'app-resume'],
      handoffs + 1
    ])
    unsubscribe()
    currentIp = '0.0.0.0'
    initialState = Promise.resolve(net(NONE, false))
    const cold: ('app-resume' | 'network-change')[] = []
    const unsubscribeCold = subscribeConnectionRevivalTriggers((reason) => cold.push(reason))
    await flush()
    currentIp = '192.168.1.42'
    await fire(WIFI, true)
    await fire(WIFI, true)
    expect([cold, connectivityHandoffs.current()]).toEqual([['network-change'], handoffs + 2])
    unsubscribeCold()
    currentOs = 'ios'
    const ios: ('app-resume' | 'network-change')[] = []
    const unsubscribeIos = subscribeConnectionRevivalTriggers((reason) => ios.push(reason))
    await fire(WIFI, true)
    await fire(WIFI, true)
    expect(ios).toEqual(['network-change', 'network-change'])
    unsubscribeIos()
  })
})
