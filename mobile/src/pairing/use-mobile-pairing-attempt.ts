import { useCallback, useRef, useState } from 'react'
import type { useRouter } from 'expo-router'
import type { PairingOffer } from '../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import type { ConnectionLogEntry } from '../diagnostics/connection/connection-log-types'
import type { Translate } from '../i18n/mobile-i18n'
import {
  loadMobileOnboardingSteps,
  mobileOnboardingDestination
} from '../onboarding/mobile-onboarding-plan'
import { triggerSuccess } from '../platform/haptics/haptics'
import { useRefreshHostClient } from '../transport/connection/host-client-hooks'
import { getPairingFailureMessage } from './pairing-failure-message'
import { PAIRING_SUCCESS_HOLD_MS, waitForBeat } from './pairing-visuals'
import {
  startPreProfilePairing,
  type PreProfilePairingAttempt
} from './pre-profile-pairing-coordinator'

// Bound initial pairing to one connection timeout plus a retry.
const PAIRING_OVERALL_TIMEOUT_MS = 25_000

export function useMobilePairingAttempt({
  screen,
  router,
  t,
  setStatus,
  setErrorMessage,
  onFailure
}: {
  screen: 'confirm' | 'scan'
  router: Pick<ReturnType<typeof useRouter>, 'replace'>
  t: Translate
  setStatus: (status: 'connecting' | 'error') => void
  setErrorMessage: (message: string) => void
  onFailure?: () => void
}) {
  const refreshHostClient = useRefreshHostClient()
  const [logs, setLogs] = useState<ConnectionLogEntry[]>([])
  const [paired, setPaired] = useState(false)
  const logsRef = useRef<ConnectionLogEntry[]>([])
  const mountedRef = useRef(true)
  const activeAttempt = useRef<PreProfilePairingAttempt | null>(null)

  const resetLogs = useCallback(() => {
    logsRef.current = []
    setLogs([])
  }, [])

  const cancel = useCallback(() => {
    mountedRef.current = false
    activeAttempt.current?.dispose()
    activeAttempt.current = null
  }, [])

  const setRootRef = useCallback(
    (node: unknown): void => {
      if (node !== null) {
        mountedRef.current = true
        return
      }
      // Dispose on route detach, before passive cleanup.
      cancel()
    },
    [cancel]
  )

  const start = useCallback(
    async (offer: PairingOffer): Promise<void> => {
      // A decoded QR waits out the reticle beat and the screen may leave during it.
      if (screen === 'scan' && !mountedRef.current) {
        return
      }
      setStatus('connecting')
      resetLogs()
      activeAttempt.current?.dispose()
      const attempt = startPreProfilePairing({
        offer,
        timeoutMs: PAIRING_OVERALL_TIMEOUT_MS,
        connectOptions: {
          onLog: (entry) => {
            if (!mountedRef.current || activeAttempt.current !== attempt) {
              return
            }
            logsRef.current = [...logsRef.current, entry]
            setLogs(logsRef.current)
          }
        }
      })
      activeAttempt.current = attempt
      const finish = (): boolean => {
        const wasCurrent = activeAttempt.current === attempt
        attempt.dispose()
        if (activeAttempt.current === attempt) {
          activeAttempt.current = null
        }
        return mountedRef.current && wasCurrent
      }
      try {
        const { hostId } = await attempt.result
        if (!finish()) {
          return
        }
        // Re-pair reuses host id, so refresh must reload the persisted endpoint (STA-1840).
        refreshHostClient(hostId)
        setPaired(true)
        triggerSuccess()
        const [onboardingSteps] = await Promise.all([
          loadMobileOnboardingSteps(),
          waitForBeat(PAIRING_SUCCESS_HOLD_MS)
        ])
        if (mountedRef.current) {
          router.replace(mobileOnboardingDestination(onboardingSteps, hostId))
        }
      } catch (error) {
        const timedOut = attempt.timedOut
        if (!finish()) {
          return
        }
        console.warn(
          screen === 'scan' ? '[pair] connect failed' : '[pair-confirm] connect failed',
          error
        )
        setStatus('error')
        setErrorMessage(
          getPairingFailureMessage({
            screen,
            error,
            timedOut,
            timeoutMs: PAIRING_OVERALL_TIMEOUT_MS,
            t
          })
        )
        onFailure?.()
      }
    },
    [onFailure, refreshHostClient, resetLogs, router, screen, setErrorMessage, setStatus, t]
  )

  return { start, cancel, setRootRef, resetLogs, logs, paired }
}
