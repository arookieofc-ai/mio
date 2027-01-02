import { useLayoutEffect, useMemo } from 'react'
import { recomputeOn } from '../../../../hooks/recompute-on'
import { useNow } from '../../../../hooks/use-now'
import type { MobileSessionTab } from '../../../tabs/mobile-session-tabs'
import {
  MobileAgentMessageContext,
  MobileAgentMessageOpenContext,
  createMobileAgentMessageSource
} from './mobile-agent-message-context'

export function MobileAgentMessageProvider({
  tabs,
  terminals,
  scopeKey,
  hostKey,
  worktreeId,
  open,
  children
}: {
  tabs: readonly MobileSessionTab[]
  terminals: readonly { handle: string; agentIdentity?: string }[]
  scopeKey: unknown
  hostKey?: string
  worktreeId?: string
  open?: React.ContextType<typeof MobileAgentMessageOpenContext>
  children: React.ReactNode
}) {
  const source = useMemo(
    () =>
      recomputeOn([scopeKey, hostKey, worktreeId], () =>
        createMobileAgentMessageSource(hostKey, worktreeId)
      ),
    [scopeKey, hostKey, worktreeId]
  )
  const now = useNow(60_000)
  useLayoutEffect(() => source.update(tabs, terminals, now), [source, tabs, terminals, now])
  return (
    <MobileAgentMessageOpenContext.Provider value={open}>
      <MobileAgentMessageContext.Provider value={source}>
        {children}
      </MobileAgentMessageContext.Provider>
    </MobileAgentMessageOpenContext.Provider>
  )
}
