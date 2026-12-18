import { useEffect } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { WorkerDockPresence } from '../../../../../../../shared/agent-session/background-tasks/agent-session-background-task-wire'
import {
  formatMioSessionAddress,
  isMioSessionId
} from '../../../../../../../shared/agent-session/identity/mio-session-address'
import {
  getWindowParkVisible,
  subscribeWindowParkVisibility
} from '@/lib/window-activity/window-park-visibility'
import { getOrCreateWorkerDockFeed } from './worker-dock-feed'

/** Keep one metadata subscription while a transcript with open workers is on screen. */
export function observeWorkerDockFeed(
  target: RuntimeClientTarget,
  sessionId: string,
  presence: () => WorkerDockPresence | undefined,
  reader: { shown: () => boolean; subscribe: (changed: () => void) => () => void }
) {
  let source: string | undefined
  let release: (() => void) | undefined
  const update = () => {
    const current = presence()
    const visible = current?.open && reader.shown() && getWindowParkVisible()
    const nextSource = visible ? current.revision.split(':', 1)[0] : undefined
    if (nextSource === source) {
      return
    }
    release?.()
    source = nextSource
    release = visible
      ? getOrCreateWorkerDockFeed(target, sessionId, current)?.subscribe(() => {}, false)
      : undefined
  }
  const stopReaders = reader.subscribe(update)
  const stopVisibility = subscribeWindowParkVisibility(update)
  update()
  return {
    update,
    dispose: () => {
      stopReaders()
      stopVisibility()
      release?.()
      release = undefined
    }
  }
}

const seededSources = new Set<string>()
const seedingSources = new Set<string>()
/** One visible cold read per source that succeeded; a failed one runs again when the window or pane
 *  shows again. Steady empty sources allocate no feed or watcher. */
export function useWorkerDockColdSeed(
  target: RuntimeClientTarget,
  sessionId: string,
  visible: boolean,
  presence?: WorkerDockPresence
) {
  const key = `${target.kind === 'local' ? 'local' : target.environmentId}\0${sessionId}`
  useEffect(() => {
    if (!visible || presence || !isMioSessionId(sessionId) || seededSources.has(key)) {
      return
    }
    let stop: (() => void) | undefined
    const unsubscribe = () => {
      stop?.()
      stop = undefined
    }
    const seed = () => {
      if (!getWindowParkVisible() || seededSources.has(key) || seedingSources.has(key)) {
        return
      }
      seedingSources.add(key)
      void callRuntimeRpc(target, 'orchestration.workerDockRead', {
        party: formatMioSessionAddress(sessionId),
        seed: true,
        includeRows: false,
        currentOnly: true
      })
        .then(() => {
          seededSources.add(key)
          unsubscribe()
        })
        .catch(() => {})
        .finally(() => seedingSources.delete(key))
    }
    stop = subscribeWindowParkVisibility(seed)
    seed()
    return unsubscribe
  }, [target, sessionId, visible, presence, key])
}
