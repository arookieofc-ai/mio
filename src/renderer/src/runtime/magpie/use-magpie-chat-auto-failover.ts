import { useEffect, useRef } from 'react'
import { useAppStore } from '@/store/index'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { executionHostIdForStructuredTarget } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { MagpieAccountsResponse } from '../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useIsMagpieAvailable } from './magpie-availability'
import { loadMagpieCached } from './magpie-query-cache'
import { tryMagpieAutoFailover, useMagpieAutoFailoverEnabled } from './magpie-auto-failover'
import {
  extractRateLimitStateProviders,
  reconcileMagpieAccountsWithProviders
} from '@/components/status-bar/accounts/magpie-account-usage-sync'

const MAX_RECORDED_TURNS = 500
const attemptedUsageLimitTurns = new Set<string>()

function recordAttemptedTurn(turnKey: string): boolean {
  if (attemptedUsageLimitTurns.has(turnKey)) {
    return false
  }
  if (attemptedUsageLimitTurns.size >= MAX_RECORDED_TURNS) {
    const oldest = attemptedUsageLimitTurns.values().next().value
    if (oldest !== undefined) {
      attemptedUsageLimitTurns.delete(oldest)
    }
  }
  attemptedUsageLimitTurns.add(turnKey)
  return true
}

function canAgentAutoSwitch(args: {
  agent: string
  canSwitchAccount: boolean | undefined
  canSwitchAntigravityAccount: boolean | undefined
}): boolean {
  if (args.agent === 'antigravity') {
    return args.canSwitchAntigravityAccount === true
  }
  if (args.agent === 'claude') {
    return args.canSwitchAccount === true
  }
  return args.canSwitchAccount !== false
}

/**
 * When a structured chat stops on a usage limit and Magpie auto-switch is enabled,
 * switches to the healthiest sibling account and seamlessly continues the chat turn.
 */
export function useMagpieChatAutoFailover({
  target,
  sessionId,
  agent,
  usageLimitTurnItemId,
  usageLimitContinueDisabled,
  recoveryReadCurrent,
  canSwitchAccount,
  canSwitchAntigravityAccount,
  continueUsageLimit
}: {
  target: RuntimeClientTarget
  sessionId: string
  agent: string
  usageLimitTurnItemId: string | null
  usageLimitContinueDisabled: boolean
  recoveryReadCurrent: boolean
  canSwitchAccount: boolean | undefined
  canSwitchAntigravityAccount: boolean | undefined
  continueUsageLimit: (hadFocus?: boolean) => void
}): void {
  const magpieAvailable = useIsMagpieAvailable(target)
  const [autoFailoverEnabled] = useMagpieAutoFailoverEnabled()
  const continueRef = useRef(continueUsageLimit)
  useEffect(() => {
    continueRef.current = continueUsageLimit
  }, [continueUsageLimit])

  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const hostId = executionHostIdForStructuredTarget(target)

  useEffect(() => {
    if (
      usageLimitTurnItemId === null ||
      usageLimitContinueDisabled ||
      !recoveryReadCurrent ||
      !magpieAvailable ||
      !autoFailoverEnabled
    ) {
      return
    }
    if (!canAgentAutoSwitch({ agent, canSwitchAccount, canSwitchAntigravityAccount })) {
      return
    }
    const turnKey = `${hostId}:${sessionId}:${usageLimitTurnItemId}`
    if (!recordAttemptedTurn(turnKey)) {
      return
    }

    let cancelled = false
    const rpcTarget: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }

    void (async () => {
      try {
        const accounts = await loadMagpieCached({
          target: rpcTarget,
          sliceKey: 'accounts',
          loader: async () =>
            (await callRuntimeRpc<MagpieAccountsResponse>(rpcTarget, 'magpie.accounts', {}))
              .accounts
        })
        if (cancelled) {
          return
        }
        const reconciled =
          rpcTarget.kind === 'local'
            ? reconcileMagpieAccountsWithProviders(
                accounts,
                extractRateLimitStateProviders(useAppStore.getState().rateLimits)
              )
            : accounts
        const result = await tryMagpieAutoFailover({
          target: rpcTarget,
          agent,
          accounts: reconciled,
          forceActiveExhausted: true,
          chatContinuing: true
        })
        if (cancelled || !result.switched) {
          return
        }
        if (rpcTarget.kind === 'local') {
          void useAppStore.getState().refreshRateLimits()
        }
        continueRef.current(false)
      } catch (error) {
        console.warn(`Magpie chat auto-failover failed for ${agent}:`, error)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [
    agent,
    autoFailoverEnabled,
    canSwitchAccount,
    canSwitchAntigravityAccount,
    environmentId,
    hostId,
    magpieAvailable,
    recoveryReadCurrent,
    sessionId,
    usageLimitContinueDisabled,
    usageLimitTurnItemId
  ])
}

export function resetMagpieChatAutoFailoverStateForTests(): void {
  attemptedUsageLimitTurns.clear()
}
