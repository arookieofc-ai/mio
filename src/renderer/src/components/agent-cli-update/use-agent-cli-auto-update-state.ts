import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { useEffect, useState } from 'react'
import {
  getAgentCliAutoUpdateBridge,
  isAgentCliAutoUpdateState,
  type AgentCliAutoUpdateState
} from '@/lib/agent-cli-update/agent-cli-auto-update-contract'

/** Reads the host-owned auto-update state and follows host changes. */
export function useAgentCliAutoUpdateState(): AgentCliAutoUpdateState | null {
  const [state, setState] = useState<AgentCliAutoUpdateState | null>(null)

  useEffect(() => {
    if (isPairedWebClientWindow()) {
      return
    }
    const bridge = getAgentCliAutoUpdateBridge()
    if (!bridge) {
      return
    }
    let active = true
    let received = false
    const unsubscribe = bridge.onChanged((next) => {
      if (!active || !isAgentCliAutoUpdateState(next)) {
        return
      }
      received = true
      setState(next)
    })
    // Evaluate first so a due rollout settles before the first read; the host re-reads after it.
    void bridge
      .evaluate()
      .catch(() => undefined)
      .then(() => bridge.getState())
      .then((next) => {
        if (active && !received && isAgentCliAutoUpdateState(next)) {
          setState(next)
        }
      })
      .catch(() => {})
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return state
}
