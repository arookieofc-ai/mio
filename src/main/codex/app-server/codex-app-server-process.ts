import type { ProviderRelayLaunch } from '../../provider-relay/provider-relay-launch'
import type { EventEmitter } from 'node:events'
import { createClaudeChildTreeReaper } from '../../claude/child-process/claude-agent-sdk-exit-proof'
import type { ManagedProviderProcess } from '../../provider-process/managed-provider-process'
import { awaitProviderChildSpawn } from '../../provider-process/provider-child'
import type { ProviderProcessLaunch } from '../../provider-process/provider-process-launch'
import { launchRelayedProviderProcess } from '../../provider-relay/app-provider-relays'
import { isJsonRpcAnswerAbove } from '../../provider-relay/relayed-json-rpc-lines'
import { CODEX_RELAY_WORK_MARKERS } from './codex-app-server-relay'

export type CodexChannelProcess = Pick<
  ManagedProviderProcess,
  'rootVerdict' | 'close' | 'onExit' | 'lastCloseResult' | 'stderrTail' | 'spawnAbsence'
> & {
  beforeTurn?: () => void
  child: EventEmitter &
    Pick<ManagedProviderProcess['child'], 'pid' | 'stdin' | 'stdout' | 'watcherPid' | 'outcomeLost'>
}

export async function openCodexProcess(
  launch: ProviderProcessLaunch,
  spawnLocal: () => ManagedProviderProcess,
  relayChatKey?: string,
  channel?: CodexChannelProcess,
  relayOptions?: Pick<ProviderRelayLaunch, 'beforeSpawn' | 'only'>
) {
  // The SSH server owns the process tree. The channel is paused after reading its startup banner.
  if (channel) {
    return {
      managed: channel,
      relayed: null,
      tree: undefined,
      requestFloor: 0,
      awaitSpawn: () => channel.child.stdout.resume()
    }
  }
  let requestFloor = Number.POSITIVE_INFINITY
  const relayed = relayChatKey
    ? await launchRelayedProviderProcess(launch, {
        ...relayOptions,
        chatKey: relayChatKey,
        markers: CODEX_RELAY_WORK_MARKERS,
        passWhileHeld: (line) => isJsonRpcAnswerAbove(line, requestFloor)
      })
    : null
  requestFloor = relayed?.child.attachResult?.maxClientRequestId ?? 0
  if (!relayed) {
    await relayOptions?.beforeSpawn?.()
  }
  const managed = relayed?.managed ?? spawnLocal()
  const tree = relayed
    ? undefined
    : createClaudeChildTreeReaper(managed.child, {
        site: 'codex-app-server-child-close',
        exited: () => managed.rootVerdict === 'exited',
        supervised: managed.supervised
      })
  return {
    managed,
    relayed,
    tree,
    requestFloor,
    awaitSpawn: () => awaitProviderChildSpawn(managed.child)
  }
}
